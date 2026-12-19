/**
 * The one-week floor on an ascension (routeFinder.ts `MIN_LEG_SECONDS`) and one-day builds
 * (`isOneDayBuild`), on the specs' frozen maxed table (specTable.ts).
 */
import { describe, expect, it } from 'vitest';
import { getLocalTimestampInTimezone, PACIFIC_TIMEZONE } from 'lib/planners/events';
import {
  chainPricer,
  findRoutes,
  isOneDayBuild,
  MIN_LEG_SECONDS,
  polishFound,
  type FindOptions,
  type Route,
} from './routeFinder';
import { loadSpecTable } from './specTable';
import { shiftedLookup, tablePeak } from './table';
import type { BuildParams } from './precomputedLeg';

const table = await loadSpecTable();
const lookup = shiftedLookup(table, 0);
const pt = (date: string, time: string) => getLocalTimestampInTimezone(date, time, PACIFIC_TIMEZONE);

const search = (o: FindOptions) => polishFound(lookup, o, findRoutes(lookup, o));
const legSeconds = (r: Route) => r.legs.map(l => l.end - l.start);

describe('one-week floor', { timeout: 60_000 }, () => {
  // Allan's case: from 221, the 5- and 12-ascension routes took 2-day hops (279 → 280) to make up the count.
  const base: FindOptions = { startTE: 221, start: pt('2026-11-27', '10:00'), final: 490, maxAscensions: 12 };

  it('keeps every prestige of a longer route to a week or more', () => {
    const found = search({ ...base, minLegSeconds: MIN_LEG_SECONDS });
    const routes = found.byAscensions.filter((r): r is Route => !!r);
    expect(routes.length).toBeGreaterThan(1);
    for (const r of routes) {
      if (r.legs.length < 2) continue;
      for (const s of legSeconds(r)) expect(s).toBeGreaterThanOrEqual(MIN_LEG_SECONDS);
    }
  });

  it('finds short hops without it, so the floor is what removes them', () => {
    const found = search(base);
    const short = found.byAscensions.some(r => r && r.legs.length > 1 && legSeconds(r).some(s => s < MIN_LEG_SECONDS));
    expect(short).toBe(true);
  });

  it('leaves the fastest route alone when it already keeps to a week', () => {
    const free = search(base).best!;
    const floored = search({ ...base, minLegSeconds: MIN_LEG_SECONDS }).best!;
    if (legSeconds(free).every(s => s >= MIN_LEG_SECONDS)) expect(floored.end).toBeCloseTo(free.end, 0);
    else expect(floored.end).toBeGreaterThanOrEqual(free.end - 60);
  });

  it('still answers one ascension straight to a target under a week away', () => {
    // From mid-sale with a high TE, one TE up is a matter of hours.
    const o: FindOptions = { startTE: 360, start: pt('2026-11-27', '10:00'), final: 361, maxAscensions: 3 };
    const free = search(o).byAscensions[1]!;
    expect(free.seconds).toBeLessThan(MIN_LEG_SECONDS);
    const found = search({ ...o, minLegSeconds: MIN_LEG_SECONDS });
    expect(found.byAscensions[1]?.end).toBe(free.end);
    // Two ascensions would need two prestiges a week or more each, both inside one TE: none.
    expect(found.byAscensions[2]).toBeNull();
  });

  it('prices a chain with a short hop as no route', () => {
    const o = { ...base, minLegSeconds: MIN_LEG_SECONDS };
    const pricer = chainPricer(lookup, o, false);
    expect(pricer.price([245, 279, 280, 322, 490])).toBeNull();
    expect(pricer.price([245, 280, 318, 490])).not.toBeNull();
  });
});

describe('one-day builds', { timeout: 60_000 }, () => {
  const peak = tablePeak(table)!;
  const build = (over: Partial<BuildParams>): BuildParams => ({
    sales: 1,
    tier13: false,
    waitStart: 20 * 3600,
    saleEnd: 24 * 3600,
    peakELR: peak,
    delivered: [0, 0, 0, 0, 0],
    ...over,
  });

  it('is one sale, at full rate, bought before the sale ends', () => {
    expect(isOneDayBuild(build({}), peak)).toBe(true);
    expect(isOneDayBuild(build({ sales: 2 }), peak)).toBe(false);
    expect(isOneDayBuild(build({ peakELR: peak * 0.96 }), peak)).toBe(false);
    expect(isOneDayBuild(build({ waitStart: 25 * 3600 }), peak)).toBe(false);
    // Started 5 hours into the sale: 19 hours left, and the build takes 20.
    expect(isOneDayBuild(build({}), peak, 5 * 3600)).toBe(false);
    expect(isOneDayBuild(build({}), undefined)).toBe(false);
  });

  it('marks the legs that are, and only those', () => {
    const found = search({ startTE: 221, start: pt('2026-11-27', '10:00'), final: 490, maxAscensions: 6 });
    const legs = found.byAscensions.flatMap(r => r?.legs ?? []);
    const marked = legs.filter(l => l.oneDay);
    expect(marked.length).toBeGreaterThan(0);
    for (const l of marked) {
      expect(l.sales).toBe(1);
      expect(l.rate).toBeGreaterThanOrEqual(peak * 0.998);
    }
  });
});
