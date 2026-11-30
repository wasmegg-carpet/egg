import { describe, expect, test } from 'vitest';
import { runAscensionFromC3Variant } from '@/auto/ascension';
import { openSchedule } from '@/lib/availability/schedule';
import { buildsFrom, contextAt, prefixAt, startStateAt, tailTo, variantsFrom } from './cell';
import { maxedBaseState, maxedContext } from './maxedAccount';
import { hourStart, prefixSourceFor, SEED_HOURS } from './prefixReuse';
import {
  allAvailable,
  availabilityKey,
  compileTableAvailability,
  scheduleOfTable,
  scheduleOfTableIn,
  tableAvailabilityOf,
  weekOfTable,
  withTableAvailability,
} from './availability';

/** PLAN.md's test schedule, painted in Chicago. */
function testSchedule() {
  const s = openSchedule('America/Chicago');
  for (let d = 0; d < 7; d++) {
    for (const h of [22, 23, 0, 1, 2, 3, 4, 5]) s.weekly[d * 24 + h] = 'shift';
    if (d < 5) for (let h = 9; h < 17; h++) s.weekly[d * 24 + h] = 'none';
  }
  s.dates['2027-01-12'] = 'none';
  return s;
}

describe('table availability', () => {
  const t = tableAvailabilityOf(testSchedule())!;

  test('reads the painted week into Pacific hours, dropping dates', () => {
    // Chicago 22:00 Monday is 20:00 Pacific: hour 20. Chicago 09:00 Monday is 07:00 Pacific: hour 7.
    expect(t.weekly[20]).toBe('1');
    expect(t.weekly[7]).toBe('0');
    expect(t.weekly[19]).toBe('2'); // 21:00 Chicago
    expect(t.weekly[5 * 24 + 7]).toBe('2'); // Saturday 09:00 Chicago: weekend
    expect(scheduleOfTable(t).dates).toEqual({});
    expect(t.timezone).toBe('America/Chicago');
    expect(availabilityKey(t)).toMatch(/^[0-9a-f]{8}$/);
    expect(tableAvailabilityOf(openSchedule('America/Chicago'))).toBeUndefined();
  });

  test('reads back in the zone it was painted in, exactly', () => {
    expect(weekOfTable(t, 'America/Chicago')).toEqual(testSchedule().weekly);
    const s = scheduleOfTableIn(t, 'America/Chicago');
    expect(s.timezone).toBe('America/Chicago');
    expect(s.dates).toEqual({});
    expect(scheduleOfTableIn(undefined, 'Europe/London').weekly.every(l => l === 'all')).toBe(true);
  });

  test('reads back in another zone as the same moments on its own clock', () => {
    // Chicago is 6 h behind London in January: Monday 09:00 Chicago (unavailable) is Monday 15:00 London.
    const london = weekOfTable(t, 'Europe/London');
    expect(london[15]).toBe('none');
    expect(london[14]).toBe('all'); // 08:00 Chicago
    // Sunday 22:00 Chicago (shifts only) is Monday 04:00 London: wraps into the next week.
    expect(london[4]).toBe('shift');
  });

  test('reuses a prefix only across all-available windows', () => {
    const seconds = { none: 2 * 3600, sale: 2 * 3600, boost: 2 * 3600 };
    // Tuesday 9:00 Pacific (the none seed) is 11:00 Chicago: at work. Its class never reuses.
    expect(allAvailable(t, SEED_HOURS.none, 1)).toBe(false);
    expect(prefixSourceFor(24 + 14, seconds, 200, t)).toEqual({ kind: 'fresh', reason: 'availability' });
    expect(prefixSourceFor(24 + 14, seconds, 200)).toEqual({ kind: 'reuse', seedHour: SEED_HOURS.none });
  });

  test('tailTo matches the simulator with the schedule', () => {
    const te = 200;
    for (const h of [0, 3 * 24 + 15]) {
      const start = hourStart(h);
      const ctx = contextAt(withTableAvailability(maxedContext(), t), start);
      const state = startStateAt(maxedBaseState(), te);
      const prefix = prefixAt(state, ctx);
      const variants = variantsFrom(prefix, ctx, te);
      const builds = buildsFrom(prefix, ctx, te);
      const preC3 = { actions: [], state: prefix.state, elapsedSeconds: prefix.elapsedSeconds };
      const availability = compileTableAvailability(t)!;
      for (const target of [230, 300]) {
        variants.forEach((v, i) => {
          const sim = runAscensionFromC3Variant(state, preC3, v, ctx, start, 'asc', target).summary;
          const tail = tailTo(builds[i], target, { start, availability });
          expect(tail).not.toBeNull();
          expect(tail!.endTE).toBe(sim.endTE);
          expect(tail!.seconds).toBeCloseTo(sim.totalDurationSeconds, 3);
        });
      }
    }
  }, 300_000);
});
