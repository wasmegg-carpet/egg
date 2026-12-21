import { describe, expect, it } from 'vitest';
import { chainLoadoutForPlanner, handoffSchedule, readHandoff, routeToHandoff, searchWithoutHandoff } from './autoPlannerHandoff';
import { createEmptyStonePool, type AutoLoadoutInputs } from '@/auto/loadout';
import { openSchedule } from '@/lib/availability/schedule';
import { tableAvailabilityOf } from '@/buildTable/availability';
import type { Route, RouteLeg } from './routeFinder';
import type { InstantAnswer } from '@/stores/chainFinder';

const H = 3600;
const leg = (from: number, to: number, start: number, end: number, extra: Partial<RouteLeg> = {}): RouteLeg => ({
  from, to, endTE: to, start, end, sales: 2, tier13: false, rate: 1, exactFrom: from, exactEnd: to, ...extra,
});
const route = (legs: RouteLeg[]): Route => ({
  chain: legs.map(l => l.to), legs, end: legs[legs.length - 1].end, seconds: 0,
});
const answer = (extra: Partial<InstantAnswer> = {}): InstantAnswer => ({
  found: {} as InstantAnswer['found'], ms: 0, mode: 'te', startTE: 200, start: 1000 * H, final: 300,
  timezone: 'America/Chicago', hypothetical: true, inProgress: null,
  blocks: { availability: '' }, waitForEggs: true,
  startDelivered: [0, 0, 0, 0, 0], siloMode: false, earningsShift: 0,
  options: { startTE: 200, start: 1000 * H, final: 300, maxAscensions: 12 }, ...extra,
});

describe('routeToHandoff', () => {
  it('maps legs to targets and builds, and a waited prestige to the previous end', () => {
    const r = route([
      leg(200, 250, 1000 * H, 1100 * H, { sales: 3, tier13: true }),
      leg(252, 300, 1105 * H, 1200 * H, { waited: 5 * H }),
    ]);
    const h = routeToHandoff(answer({ siloMode: true }), r);
    expect(h.targets).toEqual([250, 300]);
    expect(h.start).toBe(1000 * H);
    expect(h.variantOverrides).toEqual({ 0: '3-sale-tier13', 1: '2-sale' });
    expect(h.endTimeOverrides).toEqual({ 0: 1105 * H });
    expect(h.siloMode).toBe(true);
  });

  it('continues the ascension in progress to a waited first prestige', () => {
    const r = route([leg(210, 250, 1010 * H, 1100 * H, { waited: 2 * H })]);
    const h = routeToHandoff(answer({ hypothetical: false, inProgress: { claimedTE: 200 } }), r, 1000 * H);
    expect(h.targets).toEqual([210, 250]);
    expect(h.start).toBe(1000 * H);
    expect(h.variantOverrides).toEqual({ 0: 'continue', 1: '2-sale' });
    expect(h.endTimeOverrides).toEqual({ 0: 1010 * H });
  });

  it('ends a continued first ascension at the moment the player fixed', () => {
    const r = route([
      leg(200, 215, 1000 * H, 1200 * H, { continued: true, until: 1200 * H, sales: 0 }),
      leg(215, 250, 1200 * H, 1400 * H),
    ]);
    const h = routeToHandoff(answer({ hypothetical: false, inProgress: { claimedTE: 200 } }), r, 1000 * H);
    expect(h.targets).toEqual([215, 250]);
    expect(h.start).toBe(1000 * H);
    expect(h.variantOverrides).toEqual({ 0: 'continue', 1: '2-sale' });
    expect(h.endTimeOverrides).toEqual({ 0: 1200 * H });
  });

  it('never starts a plan from the save before now', () => {
    const r = route([leg(200, 250, 1001 * H, 1100 * H)]);
    const h = routeToHandoff(answer({ hypothetical: false }), r, 1003 * H);
    expect(h.start).toBe(1003 * H);
  });

  it('starts a route from the save from the backup, a hypothetical one from its TE', () => {
    const r = route([leg(200, 250, 1000 * H, 1100 * H)]);
    expect(routeToHandoff(answer({ hypothetical: false }), r, 1000 * H).fromSave).toBe(true);
    expect(routeToHandoff(answer(), r).fromSave).toBe(false);
  });
});

const chainLoadout = (): AutoLoadoutInputs => {
  const stones = createEmptyStonePool();
  stones.lunar = { 2: 0, 3: 7, 4: 6 };
  stones.quantum = { 2: 14, 3: 20, 4: 5 };
  return {
    earnings: [{ artifactId: 'tungsten-ankh-3-3', stones: [] }] as AutoLoadoutInputs['earnings'],
    delivery: {
      mode: 'fixed',
      artifactIds: ['quantum-metronome-4-2', 'interstellar-compass-4-2', 'gusset-4-3', 'lunar-totem-4-3'],
    },
    stones,
  };
};

describe('loadout', () => {
  it('carries the artifacts and stones the answer was searched with', () => {
    const r = route([leg(200, 250, 1000 * H, 1100 * H)]);
    expect(routeToHandoff(answer({ loadout: chainLoadout() }), r).loadout).toEqual(chainLoadout());
    expect(routeToHandoff(answer(), r).loadout).toBeUndefined();
  });

  it('swaps the stand-in stone holder for an owned one with as many slots', () => {
    const inventory: AutoLoadoutInputs = {
      ...chainLoadout(),
      delivery: {
        mode: 'auto',
        candidates: [
          { artifactId: 'quantum-metronome-4-2', slots: 3, isTarget: true },
          { artifactId: 'demeters-necklace-3-2', slots: 2, isTarget: false },
          { artifactId: 'demeters-necklace-4-3', slots: 3, isTarget: false },
        ],
      },
    };
    const out = chainLoadoutForPlanner(chainLoadout(), inventory);
    expect(out.delivery).toEqual({
      mode: 'fixed',
      artifactIds: ['quantum-metronome-4-2', 'interstellar-compass-4-2', 'gusset-4-3', 'demeters-necklace-4-3'],
    });
    expect(out.stones).toEqual(chainLoadout().stones);
    // Nothing owned with three slots: the stand-in stays, as the search assumed it.
    const none = { ...inventory, delivery: { mode: 'auto' as const, candidates: [] } };
    expect(chainLoadoutForPlanner(chainLoadout(), none)).toEqual(chainLoadout());
    expect(chainLoadoutForPlanner(chainLoadout(), null)).toEqual(chainLoadout());
  });
});

describe('URL', () => {
  it('reads a handoff back and strips it', () => {
    const h = routeToHandoff(answer(), route([leg(200, 300, 1000 * H, 1100 * H)]));
    const search = `?playerId=EI1&tab=auto-planner&chain=${encodeURIComponent(JSON.stringify(h))}`;
    expect(readHandoff(search)).toEqual(h);
    expect(searchWithoutHandoff(search)).toBe('?playerId=EI1&tab=auto-planner');
    expect(readHandoff('?chain=nope')).toBeNull();
  });

  it('reads a loadout back, and drops one that is not readable', () => {
    const h = routeToHandoff(answer({ loadout: chainLoadout() }), route([leg(200, 300, 1000 * H, 1100 * H)]));
    expect(readHandoff(`?chain=${encodeURIComponent(JSON.stringify(h))}`)?.loadout).toEqual(chainLoadout());
    const bad = { ...h, loadout: { earnings: 'x' } };
    expect(readHandoff(`?chain=${encodeURIComponent(JSON.stringify(bad))}`)?.loadout).toBeUndefined();
  });
});

describe('handoffSchedule', () => {
  /** PLAN.md's test week, painted in Chicago. */
  function week() {
    const s = openSchedule('America/Chicago');
    for (let d = 0; d < 7; d++) for (const h of [22, 23, 0, 1, 2, 3, 4, 5]) s.weekly[d * 24 + h] = 'shift';
    return s;
  }
  const mine = () => {
    const s = openSchedule('America/Chicago');
    s.weekly[30] = 'none'; // the player's own hours: replaced by the table's
    s.dates['2027-03-01'] = 'none';
    return s;
  };

  it("gives the Auto planner the table's week and keeps the player's dates", () => {
    const out = handoffSchedule({ tableWeek: tableAvailabilityOf(week())!, blocks: { availability: 'x' } }, mine());
    expect(out.schedule.weekly).toEqual(week().weekly);
    expect(out.schedule.dates).toEqual({ '2027-03-01': 'none' });
    expect(out.schedule.timezone).toBe('America/Chicago');
    expect(out.enabled).toBe(true);
  });

  it('gives a store table as always available', () => {
    const out = handoffSchedule({ blocks: { availability: 'x' } }, mine());
    expect(out.schedule.weekly.every(l => l === 'all')).toBe(true);
    expect(out.schedule.dates).toEqual({ '2027-03-01': 'none' });
    expect(out.enabled).toBe(true);
  });

  it('is off when neither the dates were applied nor the week restricts anything', () => {
    expect(handoffSchedule({ blocks: { availability: '' } }, mine()).enabled).toBe(false);
    expect(handoffSchedule({ tableWeek: tableAvailabilityOf(week())!, blocks: { availability: '' } }, mine()).enabled).toBe(true);
  });
});
