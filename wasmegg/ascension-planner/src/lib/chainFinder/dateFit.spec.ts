/**
 * Blackout dates in Chain Finder (lib/availability/SPLIT.md §5): no build may run into a date that isn't
 * fully Available; a prestige waits until a build fits, and only the builds that fit are used.
 */
import { describe, expect, it } from 'vitest';
import { getLocalTimestampInTimezone, PACIFIC_TIMEZONE } from 'lib/planners/events';
import { countTEThresholdsPassed } from '@/lib/truthEggs';
import { canonicalDelivered, EGG_ORDER, pacificHourOfWeek, spreadLaying, type BuildParams } from './precomputedLeg';
import { solveTEDistributionForDeadline } from '@/auto/shifts/te-wait';
import type { VirtueEgg } from '@/types';
import {
  buildFits,
  findRoutes,
  MAX_DATE_WAIT,
  mergeBlocked,
  nextHour,
  polishFound,
  prestigeWithBuilds,
  type Blocked,
  type BuildLookup,
  type Route,
} from './routeFinder';
import { loadSpecTable } from './specTable';

const table = await loadSpecTable();
const pt = (date: string, time: string) => getLocalTimestampInTimezone(date, time, PACIFIC_TIMEZONE);
const day = (date: string): [number, number] => [pt(date, '00:00'), pt(date, '00:00') + 86400];
const H = 3600;

const build = (waitStart: number, sales = 1): BuildParams => ({
  sales,
  tier13: false,
  waitStart,
  saleEnd: 0,
  peakELR: 1e12,
  delivered: [...canonicalDelivered(300)],
});

describe('buildFits', () => {
  const dates = mergeBlocked([day('2026-12-25')]);
  const b = build(40 * H);

  it('fits when the build is done before the date begins', () => {
    expect(buildFits(b, pt('2026-12-23', '07:00'), dates)).toBe(true);
    expect(buildFits(b, pt('2026-12-23', '08:00'), dates)).toBe(true); // done at midnight exactly
  });

  it("doesn't fit when the build runs into the date, starts on it, or the dates are none", () => {
    expect(buildFits(b, pt('2026-12-23', '09:00'), dates)).toBe(false);
    expect(buildFits(b, pt('2026-12-25', '10:00'), dates)).toBe(false);
    expect(buildFits(b, pt('2026-12-26', '00:00'), dates)).toBe(true);
    expect(buildFits(b, pt('2026-12-25', '10:00'), [])).toBe(true);
    expect(buildFits(b, pt('2026-12-25', '10:00'), undefined)).toBe(true);
  });
});

describe('prestigeWithBuilds', () => {
  const eggs = [...canonicalDelivered(300)];

  it('without dates, is the next whole hour and its cell, as before', () => {
    const t = pt('2026-12-01', '06:20');
    const p = prestigeWithBuilds(table.lookup, 300, t, eggs, null, undefined, undefined);
    expect(p.at).toBe(nextHour(t));
    expect(p.builds).toEqual(table.lookup(300, pacificHourOfWeek(nextHour(t))));
  });

  it('keeps only the builds that fit, and waits for an hour where one does', () => {
    // A short build only at 10 PM: the long one never fits before the date that night.
    const short = build(1 * H, 1);
    const long = build(30 * H, 2);
    const lookup: BuildLookup = (_te, hour) => (hour % 24 === 22 ? [long, short] : [long]);
    const dates = mergeBlocked([day('2026-12-25')]);
    const t = pt('2026-12-24', '05:30');
    const p = prestigeWithBuilds(lookup, 300, t, eggs, null, dates, dates);
    expect(p.at).toBe(pt('2026-12-24', '22:00'));
    expect(p.builds).toEqual([short]);
  });

  it('waits out the date when nothing fits before it, the farm laying on', () => {
    const lookup: BuildLookup = () => [build(30 * H)];
    const dates = mergeBlocked([day('2026-12-25')]);
    const t = pt('2026-12-24', '05:30');
    const farm = { egg: 1, rate: 1e12 };
    const p = prestigeWithBuilds(lookup, 300, t, eggs, farm, dates, dates);
    expect(p.at).toBe(pt('2026-12-26', '00:00'));
    expect(p.builds).toHaveLength(1);
    expect(p.eggs.reduce((n, d, i) => n + d - eggs[i], 0)).toBeCloseTo(1e12 * (p.at - t), -3);
  });

  it('gives up past MAX_DATE_WAIT', () => {
    const lookup: BuildLookup = () => [build(30 * H)];
    const t = pt('2026-12-01', '05:30');
    const dates: Blocked = [[t + 10 * H, t + MAX_DATE_WAIT + 10 * 86400]];
    const p = prestigeWithBuilds(lookup, 300, t, eggs, null, undefined, dates);
    expect(p.builds).toEqual([]);
  });
});

describe('spreadLaying', () => {
  it('lays cheapest next TE first and ends part-way on the next in line', () => {
    const start = [...canonicalDelivered(300)];
    const rate = 1e13;
    const s = spreadLaying(start, rate, 30 * 86400, 2);
    expect(s.delivered.reduce((n, d, i) => n + d - start[i], 0)).toBeCloseTo(rate * 30 * 86400, -4);
    const te = (d: number[]) => d.reduce((n, x) => n + countTEThresholdsPassed(x), 0);
    const one = [...start];
    one[2] += rate * 30 * 86400;
    expect(te(s.delivered)).toBeGreaterThan(te(one));
    expect(s.lastTE).not.toBeNull();
    expect(s.lastTE!).toBeLessThanOrEqual(30 * 86400);
    // Going on in two parts is the same as in one.
    const a = spreadLaying(start, rate, 10 * 86400, 2);
    const b = spreadLaying(a.delivered, rate, 20 * 86400, a.egg);
    b.delivered.forEach((d, i) => expect(d / s.delivered[i]).toBeCloseTo(1, 9));
  });

  it("agrees with the Auto planner's end-time distribution on whole TEs", () => {
    // Counts on whole thresholds, as the Auto planner's distribution assumes.
    const start = [...canonicalDelivered(280)];
    const rate = 4e12;
    for (const days of [3, 17, 60]) {
      const seconds = days * 86400;
      const mine = spreadLaying(start, rate, seconds, 0);
      const byEgg = (d: number[]) => Object.fromEntries(EGG_ORDER.map((e, i) => [e, d[i]])) as Record<VirtueEgg, number>;
      const tes = (d: number[]) => Object.fromEntries(EGG_ORDER.map((e, i) => [e, countTEThresholdsPassed(d[i])])) as Record<VirtueEgg, number>;
      const aap = solveTEDistributionForDeadline(tes(start), byEgg(start), rate, seconds);
      expect(tes(mine.delivered)).toEqual(aap.targets);
      if (aap.partial) expect(EGG_ORDER[mine.egg]).toBe(aap.partial.egg);
    }
  });

  it('lays nothing without time or rate', () => {
    const start = [...canonicalDelivered(300)];
    expect(spreadLaying(start, 0, 100, 3)).toEqual({ delivered: start, egg: 3, lastTE: null });
    expect(spreadLaying(start, 1e12, 0, 3)).toEqual({ delivered: start, egg: 3, lastTE: null });
  });
});

describe('a search with blackout dates', () => {
  const start = pt('2026-10-22', '01:30');
  // Six ascensions: enough for the routes these check, and light enough to run beside the other specs.
  const base = { startTE: 226, start, final: 490, maxAscensions: 6 };
  const search = (o: Parameters<typeof findRoutes>[1]) => polishFound(table.lookup, o, findRoutes(table.lookup, o));

  /** Every prestige's build (found again by its TE, hour and sales) is done before the dates. */
  function buildsClear(r: Route, dates: Blocked): boolean {
    return r.legs.every(l => {
      if (l.continued) return true;
      const cell = table.lookup(l.from, pacificHourOfWeek(Math.floor(l.start / H) * H)) ?? [];
      const used = cell.filter(b => b.sales === l.sales && b.tier13 === l.tier13);
      return used.length > 0 && used.some(b => buildFits(b, l.start, dates));
    });
  }

  it('never starts a build that runs into a date, and is no sooner than without dates', () => {
    const free = search(base).best!;
    // A date in the middle of the second build: under the old rule only that day's prestige moved.
    const second = free.legs[1];
    const mid = second.start + 6 * H;
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: PACIFIC_TIMEZONE }).format(mid * 1000);
    const dates = mergeBlocked([day(date)]);
    const found = search({ ...base, avoid: dates, dates });
    expect(found.best).toBeTruthy();
    for (const r of found.byAscensions.filter((r): r is Route => r !== null)) expect(buildsClear(r, dates)).toBe(true);
    expect(found.best!.end).toBeGreaterThanOrEqual(free.end);
  }, 120_000);

  it('finds the same routes as before when there are no dates', () => {
    const a = search(base);
    const b = search({ ...base, dates: [] });
    expect(b.best!.chain).toEqual(a.best!.chain);
    expect(b.best!.end).toBe(a.best!.end);
  }, 120_000);
});
