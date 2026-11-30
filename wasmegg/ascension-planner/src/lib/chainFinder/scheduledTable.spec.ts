/**
 * Chain Finder with a table's own availability schedule (lib/availability/PLAN.md §7): scheduled tails
 * are worked out per target with buildTable/cell.ts's simulator-matched tailTo, sweeps agree with
 * them, and a search runs with them. The frozen spec table was built without a schedule; its builds
 * stand in for a scheduled table's here (the tail math is what's under test, checked against the
 * simulator in buildTable/availability.spec.ts).
 */
import { blockedSpans, datesOnly } from '@/stores/chainFinder';
import { WEEK_HOURS } from '@/lib/availability/localTime';
import { describe, expect, it } from 'vitest';
import { getLocalTimestampInTimezone, PACIFIC_TIMEZONE } from 'lib/planners/events';
import { openSchedule } from '@/lib/availability/schedule';
import { compileTableAvailability, tableAvailabilityOf } from '@/buildTable/availability';
import { pacificHourOfWeek, sweepTails, tailTo } from './precomputedLeg';
import { tailTo as cellTail } from '@/buildTable/cell';
import { findRoutes, polishFound } from './routeFinder';
import { loadSpecTable } from './specTable';

const table = await loadSpecTable();
const pt = (date: string, time: string) => getLocalTimestampInTimezone(date, time, PACIFIC_TIMEZONE);

function testWeek() {
  const s = openSchedule('America/Chicago');
  for (let d = 0; d < 7; d++) {
    for (const h of [22, 23, 0, 1, 2, 3, 4, 5]) s.weekly[d * 24 + h] = 'none';
    if (d < 5) for (let h = 9; h < 17; h++) s.weekly[d * 24 + h] = 'none';
  }
  return tableAvailabilityOf(s)!;
}

describe('scheduled tables in Chain Finder', () => {
  const start = pt('2026-11-23', '09:00');
  const availability = compileTableAvailability(testWeek(), start)!;
  const sched = { availability, start };
  const b = table.lookup(250, pacificHourOfWeek(start))![0];

  it('sweeps agree with the per-target tail, and the schedule moves some tails', () => {
    const sw = sweepTails(b, 400, 0, 251, sched);
    const plain = sweepTails(b, 400, 0, 251);
    let held = 0;
    for (let target = 251; target <= 400; target++) {
      const i = target - sw.from;
      const t = tailTo(b, target, 0, sched);
      if (!t) {
        expect(Number.isNaN(sw.seconds[i])).toBe(true);
        continue;
      }
      expect(sw.seconds[i]).toBe(t.seconds);
      expect(sw.endTE[i]).toBe(t.endTE);
      const d = [0, 0, 0, 0, 0];
      sw.deliveredInto(i, d);
      expect(d).toEqual(t.delivered);
      const j = target - plain.from;
      if (Math.abs(sw.seconds[i] - plain.seconds[j]) > 1) held++;
    }
    expect(held).toBeGreaterThan(0);
  });

  it("matches buildTable/cell.ts's simulator-checked tail", () => {
    let compared = 0;
    for (const te of [200, 250, 330]) {
      for (const hour of [0, 31, 60, 101, 130, 160]) {
        const t0 = start + ((hour - pacificHourOfWeek(start) + 168) % 168) * 3600;
        const s2 = { availability, start: t0 };
        for (const build of table.lookup(te, hour) ?? []) {
          for (const flag of [false, true]) {
            const bb = flag ? { ...build, humilityFirst: true } : build;
            for (let target = te + 1; target <= Math.min(490, te + 120); target += 7) {
              const mine = tailTo(bb, target, 0, s2);
              const ref = cellTail(bb, target, s2);
              expect(!!mine).toBe(!!ref);
              if (!mine || !ref) continue;
              expect(mine.endTE).toBe(ref.endTE);
              expect(mine.seconds).toBeCloseTo(ref.seconds, 3);
              compared++;
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(500);
  });

  it('leaves tables without a schedule on the fast path', () => {
    expect(tailTo(b, 300)).toEqual(tailTo(b, 300, 0, undefined));
  });

  it('searches with a table schedule', () => {
    const o = { startTE: 250, start, final: 330, maxAscensions: 4, tableSchedule: availability };
    const t0 = performance.now();
    const found = polishFound(table.lookup, o, findRoutes(table.lookup, o));
    const ms = performance.now() - t0;
    const free = { ...o, tableSchedule: undefined };
    const t1 = performance.now();
    const plain = polishFound(table.lookup, free, findRoutes(table.lookup, free));
    const msPlain = performance.now() - t1;
    expect(found.best).toBeTruthy();
    // In the TE phase the farm never stops laying; a held shift only changes which egg the eggs land
    // on, and TE costs more eggs the higher an egg goes, so a schedule can end a route a little sooner
    // or later. It must change it, and not by much.
    expect(found.best!.end).not.toBe(plain.best!.end);
    expect(Math.abs(found.best!.end - plain.best!.end)).toBeLessThan(14 * 86400);
    console.log(`[scheduled search] ${ms.toFixed(0)} ms (free ${msPlain.toFixed(0)} ms), ${((found.best!.end - plain.best!.end) / 3600).toFixed(1)} h`);
  }, 600_000);

  it("blocks prestiges by the table's week and the player's dates, never the player's own week", () => {
    const t = testWeek()!;
    const from = pt('2027-01-11', '00:00');
    const mine = openSchedule('America/Chicago');
    for (let h = 0; h < WEEK_HOURS; h++) mine.weekly[h] = 'none'; // ignored: the table's week counts
    expect(blockedSpans(undefined, mine, from)).toEqual([]);
    mine.dates['2027-01-20'] = 'shift';
    const dateOnly = blockedSpans(undefined, mine, from);
    expect(dateOnly).toHaveLength(1);
    expect(dateOnly[0][1] - dateOnly[0][0]).toBe(86400);
    const both = blockedSpans(t, mine, from);
    expect(both.length).toBeGreaterThan(10);
    expect(both.some(([a, b]) => a <= dateOnly[0][0] && b >= dateOnly[0][1])).toBe(true);
    expect(datesOnly(mine)!.weekly.every(l => l === 'all')).toBe(true);
  });
});
