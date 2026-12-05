/**
 * Availability scenarios (lib/availability/PLAN.md §8): plans simulated on the maxed account with a
 * schedule must keep every player action where the schedule allows it.
 */
import { describe, expect, test } from 'vitest';
import { startStateAt } from '@/buildTable/cell';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { hourStart } from '@/buildTable/prefixReuse';
import { compileAvailability, levelAt, allowedSecondsBetween, openSchedule, type AvailabilitySchedule } from '@/lib/availability/schedule';
import { countAvailabilityHolds, isPlayerAction } from '@/lib/availability/actions';
import { localTime } from '@/lib/availability/localTime';
import type { Action } from '@/types/actions/meta';
import type { SimulationContext } from './types';
import { holdNextPrestige, prestigeStartAt } from './shifts/helpers/availability';
import { canonicalDelivered, EGG_ORDER, spreadLaying } from '@/lib/chainFinder/precomputedLeg';
import { countTEThresholdsPassed } from '@/lib/truthEggs';
import type { VirtueEgg } from '@/types';
import { fastest, nextState, runStep, type StepVariant } from './simHarness';

const CHI = 'America/Chicago';

/** PLAN.md's test schedule: shifts only 22:00-06:00 nightly, unavailable 09:00-17:00 weekdays. */
function testSchedule(): AvailabilitySchedule {
  const s = openSchedule(CHI);
  for (let d = 0; d < 7; d++) {
    for (const h of [22, 23, 0, 1, 2, 3, 4, 5]) s.weekly[d * 24 + h] = 'shift';
    if (d < 5) for (let h = 9; h < 17; h++) s.weekly[d * 24 + h] = 'none';
  }
  return s;
}

function contextWith(schedule: AvailabilitySchedule, from: number): SimulationContext {
  return { ...maxedContext(), availability: compileAvailability(schedule, from - 86400) };
}

interface Timed {
  action: Action;
  at: number;
  /** A shift followed by purchases or loadout changes before the next shift: a build-phase shift. */
  buildShift: boolean;
}

/** Each action with the unix second it happens at (waits carry the time; purchases take none). */
function timeline(actions: Action[], start: number): Timed[] {
  let t = start;
  const out: Timed[] = actions.map(action => {
    const at = t;
    t += action.totalTimeSeconds || 0;
    return { action, at, buildShift: false };
  });
  for (let i = 0; i < out.length; i++) {
    if (out[i].action.type !== 'shift') continue;
    for (let j = i + 1; j < out.length && out[j].action.type !== 'shift'; j++) {
      if (isPlayerAction(out[j].action.type)) {
        out[i].buildShift = true;
        break;
      }
    }
  }
  return out;
}

/** The level a moment has, read a millisecond in so a purchase right on a span's end counts as after it. */
const levelOf = (c: SimulationContext, t: number) => levelAt(c.availability, t + 1e-3);

function expectRespected(v: StepVariant, c: SimulationContext, start: number) {
  const line = timeline(v.actions, start);
  const end = line.length ? line[line.length - 1].at + (v.actions[v.actions.length - 1].totalTimeSeconds || 0) : start;
  expect(end - start).toBeCloseTo(v.summary.totalDurationSeconds, 0);
  const bad: string[] = [];
  for (const { action, at, buildShift } of line) {
    const lvl = levelOf(c, at);
    const type = action.type;
    if (type === 'shift') {
      if (buildShift ? lvl !== 'all' : lvl === 'none') bad.push(`${buildShift ? 'build' : 'TE'} shift at ${new Date(at * 1000).toISOString()} (${lvl})`);
    } else if (type === 'start_ascension') {
      if (lvl !== 'all') bad.push(`prestige at ${lvl}`);
    } else if (isPlayerAction(type) && lvl !== 'all') {
      bad.push(`${type} at ${new Date(at * 1000).toISOString()} (${lvl})`);
    }
  }
  expect(bad).toEqual([]);
}

describe('availability: one ascension keeps every action in allowed time', () => {
  // Reference week: Monday 2027-01-11 00:00 PT. Start hours chosen in the evening, before the sale,
  // and just before a working day, so holds happen in every phase.
  const cases: [string, number, number, number][] = [
    ['150→200 Mon 21:00 CT', 150, 200, 19],
    ['150→200 Thu 20:00 CT (sale next day)', 150, 200, 3 * 24 + 18],
    ['250→300 Tue 08:00 CT', 250, 300, 24 + 6],
  ];
  test.each(cases)('%s', (_name, te, target, hour) => {
    const asked = hourStart(hour);
    const c = contextWith(testSchedule(), asked);
    const start = prestigeStartAt(c, asked);
    const variants = runStep(startStateAt(maxedBaseState(), te), c, start, te, target);
    expect(variants.length).toBeGreaterThan(0);
    for (const v of variants) {
      expectRespected(v, c, start);
      expect(v.summary.endTE).toBeGreaterThanOrEqual(target);
    }
    // The schedule really did change something.
    expect(Math.max(...variants.map(v => countAvailabilityHolds(v.actions)))).toBeGreaterThan(0);
  }, 300_000);
});

describe('availability: the checker itself', () => {
  test('flags a plan simulated without the schedule', () => {
    const asked = hourStart(19);
    const c = contextWith(testSchedule(), asked);
    const start = prestigeStartAt(c, asked);
    const v = fastest(runStep(startStateAt(maxedBaseState(), 150), maxedContext(), start, 150, 200));
    expect(() => expectRespected(v, c, start)).toThrow();
  }, 300_000);

  test('holds are reported per ascension', () => {
    const asked = hourStart(19);
    const c = contextWith(testSchedule(), asked);
    const start = prestigeStartAt(c, asked);
    const withSchedule = fastest(runStep(startStateAt(maxedBaseState(), 150), c, start, 150, 200));
    const without = fastest(runStep(startStateAt(maxedBaseState(), 150), maxedContext(), start, 150, 200));
    // Measured 2026-11-22: 9 holds, ending ~10 h later than with no schedule.
    expect(countAvailabilityHolds(withSchedule.actions)).toBeGreaterThan(0);
    expect(withSchedule.summary.endTime).toBeGreaterThanOrEqual(without.summary.endTime - 3600);
  }, 300_000);
});

describe('availability: C1 counts available time only', () => {
  test('a C1 that starts at 21:50 CT keeps buying after the night', () => {
    // Mon 2027-01-11 21:50 CT = 19:50 PT; build time is 21:50-22:00, then 06:00 on.
    const asked = localTime('2027-01-11', '21:50', CHI);
    const c = contextWith(testSchedule(), asked);
    const v = fastest(runStep(startStateAt(maxedBaseState(), 150), c, asked, 150, 200));
    const line = timeline(v.actions, asked);
    // C1's purchases: every buy before the first shift.
    const firstShift = line.findIndex(x => x.action.type === 'shift');
    const c1Buys = line.slice(0, firstShift).filter(x => x.action.type === 'buy_research');
    expect(c1Buys.length).toBeGreaterThan(0);
    const morning = localTime('2027-01-12', '06:00', CHI);
    expect(c1Buys.some(x => x.at >= morning)).toBe(true);
    const last = c1Buys[c1Buys.length - 1].at;
    expect(allowedSecondsBetween(c.availability, asked, last, 'all')).toBeLessThanOrEqual(1800 + 1);
  }, 300_000);
});

describe('availability: sale-priced buys finish before a blocked sale end', () => {
  test('sale ends Sat 11:00 CT inside a Saturday 08:00-14:00 block', () => {
    const s = testSchedule();
    for (let h = 8; h < 14; h++) s.weekly[5 * 24 + h] = 'shift';
    const asked = hourStart(24 + 9); // Tue 09:00 PT
    const c = contextWith(s, asked);
    const start = prestigeStartAt(c, asked);
    const variants = runStep(startStateAt(maxedBaseState(), 200), c, start, 200, 260);
    for (const v of variants) {
      expectRespected(v, c, start);
      for (const { action, at } of timeline(v.actions, start)) {
        if (action.type !== 'buy_research') continue;
        // Any research bought on a Saturday morning has to be before the block starts.
        // CST, January. The millisecond is float residue from summing waits: a hold that ends at the
        // block's end can land a few microseconds short of it.
        const local = new Date((at + 1e-3 - 6 * 3600) * 1000);
        if (local.getUTCDay() === 6 && local.getUTCHours() >= 8 && local.getUTCHours() < 14) {
          throw new Error(`research bought in the Saturday block at ${local.toISOString()}`);
        }
      }
    }
  }, 300_000);
});

describe('availability: chains hold the next prestige', () => {
  test('two ascensions from Tue 09:00 PT, test schedule', () => {
    const asked = hourStart(24 + 9);
    const c = contextWith(testSchedule(), asked);
    const base = maxedBaseState();
    const start1 = prestigeStartAt(c, asked);
    const a1 = fastest(runStep(startStateAt(base, 180), c, start1, 180, 220));
    expectRespected(a1, c, start1);
    const next = holdNextPrestige(a1.summary, a1.actions, c);
    expect(levelOf(c, next.startTime)).toBe('all');
    expect(next.startTime).toBeGreaterThanOrEqual(a1.summary.endTime);
    if (next.heldSeconds > 0) {
      const before = Object.values(a1.summary.eggsDelivered).reduce((a, b) => a + b, 0);
      const after = Object.values(next.chainFrom.eggsDelivered).reduce((a, b) => a + b, 0);
      expect(after).toBeGreaterThan(before);
    }
    const a2 = fastest(runStep(nextState(next.chainFrom, base), c, next.startTime, next.chainFrom.endTE, 260));
    expectRespected(a2, c, next.startTime);
  }, 300_000);

  test('a held prestige spreads its wait across the eggs, as Chain Finder does', () => {
    // Two Unavailable days; the ascension ends an hour into the first.
    const sched = openSchedule('America/Los_Angeles');
    sched.dates['2027-03-01'] = 'none';
    sched.dates['2027-03-02'] = 'none';
    const end = localTime('2027-03-01', '01:00', 'America/Los_Angeles');
    const c = { availability: compileAvailability(sched, end - 86400)! };
    const eggs = canonicalDelivered(280);
    const eggsDelivered = Object.fromEntries(EGG_ORDER.map((e, i) => [e, eggs[i]])) as Record<VirtueEgg, number>;
    const finalTE = Object.fromEntries(EGG_ORDER.map((e, i) => [e, countTEThresholdsPassed(eggs[i])])) as Record<VirtueEgg, number>;
    const maxELR = 4e12;
    const summary = { endTime: end, eggsDelivered, finalTE, maxELR } as unknown as StepVariant['summary'];
    const shift = { type: 'shift', payload: { toEgg: 'humility' } } as unknown as Action;
    const next = holdNextPrestige(summary, [shift], c);
    expect(next.startTime).toBe(localTime('2027-03-03', '00:00', 'America/Los_Angeles'));
    const after = next.chainFrom.eggsDelivered;
    const laid = EGG_ORDER.reduce((n, e) => n + (after[e] - eggsDelivered[e]), 0);
    expect(laid / (maxELR * next.heldSeconds)).toBeCloseTo(1, 6);
    // The same eggs as Chain Finder's spread from the same counts.
    const cf = spreadLaying(eggs, maxELR, next.heldSeconds, EGG_ORDER.indexOf('humility'));
    EGG_ORDER.forEach((e, i) => expect(after[e] / cf.delivered[i]).toBeCloseTo(1, 6));
    // More than one egg gained, and never less TE than all on humility.
    expect(EGG_ORDER.filter(e => after[e] > eggsDelivered[e]).length).toBeGreaterThan(1);
    const te = (d: Record<VirtueEgg, number>) => EGG_ORDER.reduce((n, e) => n + countTEThresholdsPassed(d[e]), 0);
    expect(te(after)).toBeGreaterThanOrEqual(te({ ...eggsDelivered, humility: eggsDelivered.humility + maxELR * next.heldSeconds }));
  });

  test('no schedule: the prestige follows at once', () => {
    const v = { summary: { endTime: 1000 } } as unknown as StepVariant;
    expect(holdNextPrestige(v.summary, [], {}).startTime).toBe(1000);
  });
});
