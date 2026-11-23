import { describe, expect, it } from 'vitest';
import { localTime } from './localTime';
import {
  advanceAllowed,
  allowedSecondsBetween,
  blockReasonAt,
  compileAvailability,
  isUnrestricted,
  lastAllowedBefore,
  levelAt,
  nextAllowedAt,
  normalizeSchedule,
  openSchedule,
  stricter,
  type AvailabilitySchedule,
  type Level,
} from './schedule';
import { advanceFree, freeSecondsBetween, lastFreeBefore, mergeBlocked, nextAllowed } from './spans';

const CHI = 'America/Chicago';
const at = (date: string, time: string, tz = CHI) => localTime(date, time, tz);
const H = 3600;

/** Shifts only 22:00-06:00 every night; unavailable 09:00-17:00 on weekdays (the PLAN.md test schedule). */
function testSchedule(): AvailabilitySchedule {
  const s = openSchedule(CHI);
  for (let d = 0; d < 7; d++) {
    for (const h of [22, 23, 0, 1, 2, 3, 4, 5]) s.weekly[d * 24 + h] = 'shift';
    if (d < 5) for (let h = 9; h < 17; h++) s.weekly[d * 24 + h] = 'none';
  }
  return s;
}

describe('spans', () => {
  const b = mergeBlocked([
    [10, 20],
    [30, 40],
    [20, 25],
  ]);
  it('merges touching spans', () => expect(b).toEqual([[10, 25], [30, 40]]));
  it('steps out of a span', () => {
    expect(nextAllowed(5, b)).toBe(5);
    expect(nextAllowed(10, b)).toBe(25);
    expect(nextAllowed(25, b)).toBe(25);
  });
  it('counts free seconds', () => {
    expect(freeSecondsBetween(0, 50, b)).toBe(50 - 15 - 10);
    expect(freeSecondsBetween(12, 32, b)).toBe(5);
  });
  it('spends free seconds around spans', () => {
    expect(advanceFree(0, 5, b)).toBe(5);
    expect(advanceFree(0, 10, b)).toBe(10);
    expect(advanceFree(0, 11, b)).toBe(26);
    expect(advanceFree(12, 0, b)).toBe(25);
    expect(advanceFree(12, 10, b)).toBe(45);
  });
  it('finds the last free moment', () => {
    expect(lastFreeBefore(15, b)).toBe(10);
    expect(lastFreeBefore(27, b)).toBe(27);
  });
});

describe('availability schedule', () => {
  it('orders levels', () => {
    expect(stricter('all', 'shift')).toBe('shift');
    expect(stricter('none', 'shift')).toBe('none');
  });

  it('treats an all-available schedule as none at all', () => {
    expect(isUnrestricted(openSchedule(CHI))).toBe(true);
    expect(compileAvailability(openSchedule(CHI), at('2026-11-23', '00:00'))).toBeUndefined();
    expect(compileAvailability(testSchedule(), at('2026-11-23', '00:00'))).toBeDefined();
  });

  it('normalizes bad input', () => {
    const s = normalizeSchedule({ weekly: ['none', 'bogus' as Level], dates: { '2026-12-25': 'none', nope: 'shift', '2026-12-26': 'all' as never } }, CHI);
    expect(s.weekly).toHaveLength(168);
    expect(s.weekly.slice(0, 3)).toEqual(['none', 'all', 'all']);
    expect(s.dates).toEqual({ '2026-12-25': 'none' });
    expect(s.timezone).toBe(CHI);
  });

  it('answers without a schedule as if always available', () => {
    expect(levelAt(undefined, 123)).toBe('all');
    expect(nextAllowedAt(undefined, 123, 'all')).toBe(123);
    expect(advanceAllowed(undefined, 100, 50, 'all')).toBe(150);
    expect(allowedSecondsBetween(undefined, 100, 150, 'all')).toBe(50);
  });

  // Mon 23 Nov 2026 (no clock change near it).
  const c = compileAvailability(testSchedule(), at('2026-11-23', '00:00'))!;

  it('reads levels by the hour, in the zone picked', () => {
    expect(levelAt(c, at('2026-11-23', '07:00'))).toBe('all');
    expect(levelAt(c, at('2026-11-23', '10:30'))).toBe('none');
    expect(levelAt(c, at('2026-11-23', '23:00'))).toBe('shift');
    expect(levelAt(c, at('2026-11-28', '10:30'))).toBe('all'); // Saturday
  });

  it('wraps the week: Sunday night runs into Monday morning', () => {
    const sun = at('2026-11-29', '23:00');
    expect(nextAllowedAt(c, sun, 'all')).toBe(at('2026-11-30', '06:00'));
    expect(nextAllowedAt(c, sun, 'shift')).toBe(sun);
  });

  it('holds a build through the night and the working day', () => {
    // Mon 08:30: half an hour of build time before work, then 17:00-22:00.
    const t = at('2026-11-23', '08:30');
    expect(advanceAllowed(c, t, 30 * 60, 'all')).toBe(at('2026-11-23', '09:00'));
    expect(advanceAllowed(c, t, 31 * 60, 'all')).toBe(at('2026-11-23', '17:01'));
    expect(allowedSecondsBetween(c, t, at('2026-11-24', '07:00'), 'all')).toBe((0.5 + 5 + 1) * H);
    // Shifts are fine at night but not at work.
    expect(allowedSecondsBetween(c, t, at('2026-11-24', '07:00'), 'shift')).toBe((0.5 + 14) * H);
  });

  it('knows the last moment before a blocked stretch', () => {
    // Sale ends Sat 09:00 PT = 11:00 CT: free. A deadline at Tue 03:00 CT is in the night.
    expect(lastAllowedBefore(c, at('2026-11-28', '11:00'), 'all')).toBe(at('2026-11-28', '11:00'));
    expect(lastAllowedBefore(c, at('2026-11-24', '03:00'), 'all')).toBe(at('2026-11-23', '22:00'));
  });

  it('lets a date make a day stricter, never looser', () => {
    const s = testSchedule();
    s.dates['2026-11-28'] = 'shift'; // a Saturday, normally open in the day
    s.dates['2026-11-25'] = 'none'; // a Wednesday
    const d = compileAvailability(s, at('2026-11-23', '00:00'))!;
    expect(levelAt(d, at('2026-11-28', '12:00'))).toBe('shift');
    expect(levelAt(d, at('2026-11-25', '23:30'))).toBe('none'); // stricter than the night's 'shift'
    expect(levelAt(d, at('2026-11-26', '00:30'))).toBe('shift'); // next day: weekly again
    expect(blockReasonAt(d, at('2026-11-28', '12:00'), 'all')?.date).toBe('2026-11-28');
    expect(blockReasonAt(d, at('2026-11-24', '12:00'), 'all')?.date).toBeUndefined();
    expect(blockReasonAt(d, at('2026-11-24', '07:00'), 'all')).toBeNull();
  });

  it('places hours by the clock when it springs forward and falls back', () => {
    const night = openSchedule(CHI);
    for (let d = 0; d < 7; d++) for (const h of [0, 1, 2, 3, 4, 5]) night.weekly[d * 24 + h] = 'none';
    // Spring forward: Sun 14 Mar 2027, 2 AM skipped. Midnight to 6 AM is 5 real hours.
    const spring = compileAvailability(night, at('2027-03-10', '00:00'))!;
    expect(nextAllowedAt(spring, at('2027-03-14', '00:30'), 'shift')).toBe(at('2027-03-14', '06:00'));
    expect(allowedSecondsBetween(spring, at('2027-03-14', '00:00'), at('2027-03-14', '06:00'), 'shift')).toBe(0);
    expect(at('2027-03-14', '06:00') - at('2027-03-14', '00:00')).toBe(5 * H);
    // Fall back: Sun 1 Nov 2026, 1 AM twice. Midnight to 6 AM is 7 real hours, all blocked.
    const fall = compileAvailability(night, at('2026-10-28', '00:00'))!;
    const a = at('2026-11-01', '00:00');
    const b = at('2026-11-01', '06:00');
    expect(b - a).toBe(7 * H);
    expect(allowedSecondsBetween(fall, a, b, 'shift')).toBe(0);
    expect(nextAllowedAt(fall, a + 3 * H, 'shift')).toBe(b);
  });

  it('extends itself past its horizon', () => {
    const d = compileAvailability(testSchedule(), at('2026-11-23', '00:00'), 10)!;
    // A year on: Mon 22 Nov 2027, 10:30 is a working hour.
    expect(levelAt(d, at('2027-11-22', '10:30'))).toBe('none');
    expect(d.to).toBeGreaterThan(at('2027-11-22', '10:30'));
    // And advancing across the horizon in one go.
    const e = compileAvailability(testSchedule(), at('2026-11-23', '00:00'), 10)!;
    const t = advanceAllowed(e, at('2026-11-23', '06:00'), 400 * H, 'all');
    // 400 build hours at 3 h a weekday (06-09) + 2 h (17-22) ... is about 6 weeks: just check it lands free.
    expect(levelAt(e, t - 1)).toBe('all');
    expect(allowedSecondsBetween(e, at('2026-11-23', '06:00'), t, 'all')).toBe(400 * H);
  });
});
