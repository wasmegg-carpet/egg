// Reading an ascension planner plan's Humility visits, and projecting an answer into what the planner stages. The two
// fixtures are shared with `wasmegg/ascension-planner/src/lib`, which reads them from the staging side; see the README
// beside them.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { ei } from 'lib';
import { MissionType } from 'lib/missions';

import { gemBudgetFor, PlanSaveError, sliceHumilityVisits } from 'lib/mission-optimizer/plan/read';
import { projectSolvedVisit } from 'lib/mission-optimizer/plan/write';
import type { HumilityMissionsVisit, PlanSave } from 'lib/mission-optimizer/plan/schema';
import type { LaunchSolution, OptimizerSolution, SlotSummary } from 'lib/mission-optimizer/types';

const FIXTURES = new URL('../fixtures/', import.meta.url).pathname;

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(FIXTURES + name, 'utf8'));
}

const planSave = () => fixture('ascension-plan.json') as PlanSave;
const solvedVisits = fixture('solved-visits.json') as HumilityMissionsVisit[];

// The plan with one of its actions changed.
function planWith(actionId: string, patch: { totalTimeSeconds?: unknown; endState?: Record<string, unknown> }) {
  const plan = planSave();
  return {
    ...plan,
    actions: plan.actions.map(action =>
      action.id === actionId ? { ...action, ...patch, endState: { ...action.endState, ...patch.endState } } : action
    ),
  } as PlanSave;
}

describe("reading a plan's Humility visits", () => {
  it('slices one visit per run on Humility, keyed on the action that entered it', () => {
    const visits = sliceHumilityVisits(planSave());
    expect(visits.map(v => v.visitId)).toEqual(['shift_a1b2c3d', 'shift_e5e5e5e']);
    expect(visits.map(v => v.visitIndex)).toEqual([0, 1]);
  });

  it("reads each visit's budgets off the boundary action, not off the plan's end", () => {
    const [first, second] = sliceHumilityVisits(planSave());

    // The tank grows between the two visits, which is the whole reason the read is per visit:
    // `store_fuel` and `remove_fuel` exist, so a single plan-wide figure would be wrong at one of
    // them. (Epic research has no action, so that one *is* read plan-wide.)
    expect(first.fuelByEgg.get(ei.Egg.CURIOSITY)).toBe(4.5e14);
    expect(second.fuelByEgg.get(ei.Egg.CURIOSITY)).toBe(8e14);
    expect(first.tankLevel).toBe(6);
    expect(second.tankLevel).toBe(7);
    expect(first.epicResearchFTLLevel).toBe(55);
    expect(second.epicResearchFTLLevel).toBe(55);
  });

  it('never budgets Humility, which the optimizer strips from every mission', () => {
    for (const visit of sliceHumilityVisits(planSave())) {
      expect(visit.fuelByEgg.has(ei.Egg.HUMILITY)).toBe(false);
      expect([...visit.fuelByEgg.keys()].sort()).toEqual(
        [ei.Egg.CURIOSITY, ei.Egg.INTEGRITY, ei.Egg.RESILIENCE, ei.Egg.KINDNESS].sort()
      );
    }
  });

  it('counts the time the plan already spends on Humility, after the shift that arrives there', () => {
    const [first, second] = sliceHumilityVisits(planSave());
    expect(first.plannedDurationSeconds).toBe(86400);
    // Nothing scheduled there yet. Normal, and exactly the case the optimizer is for, so it must read as zero
    // rather than as an error.
    expect(second.plannedDurationSeconds).toBe(0);
  });

  it('counts a sub-second action as time rather than rounding it away', () => {
    const [first] = sliceHumilityVisits(planWith('wait_b1b1b1b', { totalTimeSeconds: 0.25 }));
    expect(first.plannedDurationSeconds).toBe(0.25);
  });

  it('never budgets a visit at the one-chicken rate the arriving shift snapshots', () => {
    // What a real plan looks like: `shift` sets population to 1, so the arrival snapshot carries
    // a rate orders of magnitude under the farm's, and the fixture's flat rates hide that.
    const plan = planSave();
    const troughed = {
      ...plan,
      actions: plan.actions.map(a =>
        a.endState.currentEgg === 'humility' && a.type === 'shift'
          ? { ...a, endState: { ...a.endState, onlineEarnings: 6e19, offlineEarnings: 4e19 } }
          : a
      ),
    };
    const [first, second] = sliceHumilityVisits(troughed);

    // Visit 1's run continues past the shift, so a later action in it witnesses the real rate.
    expect(first.earningsPerSecond).toBe(5e33);
    // Visit 2's run is the shift alone, because the plan has scheduled nothing on Humility yet, so the rate comes off
    // the action before arrival.
    expect(second.plannedDurationSeconds).toBe(0);
    expect(second.earningsPerSecond).toBe(7e33);
  });

  it('reads a plan whose very first action is already on Humility', () => {
    // The visit then has no action before it to take a rate from. `earningsRateOf(undefined)` is
    // the only caller that can be handed nothing, and reaching into it throws rather than
    // returning a rate of zero.
    const plan = planSave();
    const arrival = plan.actions.find(a => a.id === 'shift_a1b2c3d')!;
    const [first] = sliceHumilityVisits({ ...plan, actions: [arrival, ...plan.actions.slice(2)] });

    expect(first.visitId).toBe('shift_a1b2c3d');
    expect(first.earningsPerSecond).toBe(5e33);
  });

  it('takes the better of the two earnings rates', () => {
    // Offline beating online is a farm the plan leaves running unattended. The fixture's online
    // rate always wins, so a reader that consulted only `onlineEarnings` matches it exactly.
    const offlineWins = planWith('wait_b1b1b1b', { endState: { onlineEarnings: 1e30, offlineEarnings: 8e33 } });
    expect(sliceHumilityVisits(offlineWins)[0].earningsPerSecond).toBe(8e33);
  });

  it('reads absent epic research as level zero', () => {
    // The planner omits the whole map when no epic research was bought, and a default of anything
    // else silently lengthens every mission the optimizer prices.
    const [first] = sliceHumilityVisits({ ...planSave(), initialState: {} } as unknown as PlanSave);
    expect(first.epicResearchFTLLevel).toBe(0);
    expect(first.epicResearchZerogLevel).toBe(0);
  });

  // The planner always holds these fields as concrete non-negative numbers (see `requireNumber` in `read.ts`), so a
  // missing or unreadable one is a damaged plan, not a state it can legitimately be in. Reading it as zero would
  // budget the visit at nothing with no word to the player.
  it.each([
    ['tankLevel', { endState: { tankLevel: undefined } }],
    ['bankValue', { endState: { bankValue: null } }],
    ['onlineEarnings', { endState: { onlineEarnings: 'a lot' } }],
    ['fuelTankAmounts.curiosity', { endState: { fuelTankAmounts: { curiosity: -1 } } }],
    ['totalTimeSeconds', { totalTimeSeconds: -3600 }],
  ])('rejects an unreadable %s instead of reading it as zero', (field, patch) => {
    const read = () => sliceHumilityVisits(planWith('shift_a1b2c3d', patch));
    expect(read).toThrow(PlanSaveError);
    expect(read).toThrow(`"shift_a1b2c3d" has an invalid ${field}`);
  });
});

describe('what a visit has to spend on ships', () => {
  it('is the bank on arrival plus what the visit earns', () => {
    const [first] = sliceHumilityVisits(planSave());
    expect(gemBudgetFor(first, 86400) / (1.9e39 + 5e33 * 86400)).toBeCloseTo(1, 12);
    // A visit with no time still has its bank.
    expect(gemBudgetFor(first, 0)).toBe(1.9e39);
  });

  it('is the bank alone when the duration it is given is unusable', () => {
    const [first] = sliceHumilityVisits(planSave());
    expect(gemBudgetFor(first, -86400)).toBe(first.bankValue);
    expect(gemBudgetFor(first, Number.NaN)).toBe(first.bankValue);
    // ...but a fraction of a second is still earning time.
    expect(gemBudgetFor(first, 0.5)).toBe(first.bankValue + first.earningsPerSecond * 0.5);
  });
});

// A hand-built stand-in for what the solver returns. Only the fields the projection reads are
// filled: the point is the projection, and building one through the MILP would make this spec a
// solver test that fails for solver reasons.
function launch(
  ship: ei.MissionInfo.Spaceship,
  duration: ei.MissionInfo.DurationType,
  targetAfxId: ei.ArtifactSpec.Name,
  count: number
): LaunchSolution {
  return {
    ship: new MissionType(ship, duration),
    actualFuel: 0,
    actualFuelByEgg: new Map(),
    actualTime: 0,
    target: '',
    targetAfxId,
    numShipsLaunched: count,
    supplyVector: new Map(),
    legendarySupplyVector: new Map(),
  };
}

function solutionOf(runs: LaunchSolution[], overrides: Partial<OptimizerSolution> = {}): OptimizerSolution {
  const slots: SlotSummary[] = [{ loadSeconds: 0, rawLoadSeconds: 0, launches: [] }];
  return {
    bestProbability: 0,
    craftProbability: 0,
    dropProbability: 0,
    expectedCrafts: 0,
    fuelUsed: 0,
    fuelByEgg: new Map(),
    timeUnitsUsed: 950400,
    runningTimeSeconds: 933120,
    slots,
    choiceHistory: runs,
    expectedDrops: [],
    supplyByItem: new Map(),
    ownedStock: new Map(),
    recipeDag: new Map(),
    craftPrimal: new Map(),
    perTarget: [],
    jointProbability: 0,
    ...overrides,
  };
}

describe('projecting an answer into what the planner stages', () => {
  const Spaceship = ei.MissionInfo.Spaceship;
  const DurationType = ei.MissionInfo.DurationType;
  const SHIP_IN_A_BOTTLE = 25 as ei.ArtifactSpec.Name;

  it('reproduces the checked-in answer for the first visit', () => {
    const [visit] = sliceHumilityVisits(planSave());
    const expected = solvedVisits[0];

    const solved = projectSolvedVisit({
      visit,
      solution: solutionOf(
        [
          launch(Spaceship.ATREGGIES, DurationType.EPIC, SHIP_IN_A_BOTTLE, 9),
          launch(Spaceship.HENERPRISE, DurationType.LONG, SHIP_IN_A_BOTTLE, 4),
        ],
        {
          fuelByEgg: new Map([
            [ei.Egg.CURIOSITY, 5.3e14],
            [ei.Egg.RESILIENCE, 4e14],
            [ei.Egg.KINDNESS, 7.35e14],
          ]),
        }
      ),
    });

    // Every field but the gem total is exact. That one is a running sum of ship prices around
    // 1e39, so its last bits depend on the order the launches were added; the fixture carries the
    // figure a human would write and this compares against it relatively.
    const { gemCost, ...solvedRest } = solved;
    const { gemCost: expectedGemCost, ...expectedRest } = expected;
    expect(solvedRest).toEqual(expectedRest);
    expect(Math.abs(gemCost / expectedGemCost - 1)).toBeLessThan(1e-12);
  });

  it('crosses ships and durations as enum names, never as integers', () => {
    // The planner numbers durations SHORT=1/LONG=2/EPIC=3 while the protobuf here numbers them
    // from zero, so its EPIC is our TUTORIAL. Integers over this seam would be silently wrong.
    const [visit] = sliceHumilityVisits(planSave());
    const solved = projectSolvedVisit({
      visit,
      solution: solutionOf([launch(Spaceship.ATREGGIES, DurationType.EPIC, SHIP_IN_A_BOTTLE, 1)]),
    });
    expect(solved.launches[0].ship).toBe('ATREGGIES');
    expect(solved.launches[0].duration).toBe('EPIC');
    // Targets go the other way: the numeric enum is the protobuf's, with no second copy to drift.
    expect(solved.launches[0].targetAfxId).toBe(25);
  });

  it('aggregates on (ship, duration, target), collapsing repeats of one option', () => {
    const [visit] = sliceHumilityVisits(planSave());
    const solved = projectSolvedVisit({
      visit,
      solution: solutionOf([
        launch(Spaceship.ATREGGIES, DurationType.EPIC, SHIP_IN_A_BOTTLE, 9),
        launch(Spaceship.ATREGGIES, DurationType.EPIC, SHIP_IN_A_BOTTLE, 3),
      ]),
    });
    expect(solved.launches).toHaveLength(1);
    expect(solved.launches[0].count).toBe(12);
  });

  // A sleep-aware plan launches one mission both by day and overnight, as two entries. The planner flies them the
  // same way, so they are one line.
  it('folds the daytime and overnight launches of one mission into one line', () => {
    const [visit] = sliceHumilityVisits(planSave());
    const solved = projectSolvedVisit({
      visit,
      solution: solutionOf(
        [
          { ...launch(Spaceship.HENERPRISE, DurationType.SHORT, SHIP_IN_A_BOTTLE, 30), nights: 0 },
          { ...launch(Spaceship.HENERPRISE, DurationType.SHORT, SHIP_IN_A_BOTTLE, 12), nights: 1 },
        ],
        { sleepSeconds: 28800, timeUnitsUsed: 864000, runningTimeSeconds: 700000 }
      ),
    });
    expect(solved.launches).toHaveLength(1);
    expect(solved.launches[0].count).toBe(42);
    // The wall-clock length of the laid-out plan, nights included: what the planner waits the visit out for.
    expect(solved.makespanSeconds).toBe(864000);
  });

  // A doubled launch brings home twice as much, so it is not the same line as the mission at 1x. Its `event` and
  // `overhang` variants are flown alike, so those are one line.
  it('marks doubled launches on a line of their own, and a plan without an event carries no marker', () => {
    const [visit] = sliceHumilityVisits(planSave());
    const base = launch(Spaceship.HENERPRISE, DurationType.SHORT, SHIP_IN_A_BOTTLE, 0);
    const solved = projectSolvedVisit({
      visit,
      solution: solutionOf(
        [
          { ...base, numShipsLaunched: 5, variant: 'normal' },
          { ...base, numShipsLaunched: 3, variant: 'event' },
          { ...base, numShipsLaunched: 1, variant: 'overhang' },
        ],
        { eventWindowSeconds: 172800 }
      ),
    });
    expect(solved.launches.map(l => [l.count, l.doubled])).toEqual([
      [5, undefined],
      [4, true],
    ]);
    expect('doubled' in solved.launches[0]).toBe(false);

    const plain = projectSolvedVisit({
      visit,
      solution: solutionOf([{ ...base, numShipsLaunched: 2 }]),
    });
    expect(plain.launches.some(l => 'doubled' in l)).toBe(false);
  });

  it('separates the same ship aimed at two targets, which a {ship, duration, count} triple cannot', () => {
    const [visit] = sliceHumilityVisits(planSave());
    const solved = projectSolvedVisit({
      visit,
      solution: solutionOf([
        launch(Spaceship.ATREGGIES, DurationType.EPIC, SHIP_IN_A_BOTTLE, 9),
        launch(Spaceship.ATREGGIES, DurationType.EPIC, 27 as ei.ArtifactSpec.Name, 2),
      ]),
    });
    expect(solved.launches.map(l => [l.targetAfxId, l.count])).toEqual([
      [25, 9],
      [27, 2],
    ]);
  });

  it('writes no Humility key, because the planner adds that one back from its own table', () => {
    const [visit] = sliceHumilityVisits(planSave());
    const solved = projectSolvedVisit({
      visit,
      solution: solutionOf([launch(Spaceship.ATREGGIES, DurationType.EPIC, SHIP_IN_A_BOTTLE, 1)], {
        // A Humility entry can only get here if `problem-inputs.ts` stops stripping it. If that ever
        // happens the planner would double-count, so it is dropped rather than passed on.
        fuelByEgg: new Map([
          [ei.Egg.HUMILITY, 7.5e13],
          [ei.Egg.CURIOSITY, 5e13],
        ]),
      }),
    });
    expect(solved.fuelRequired).not.toHaveProperty('humility');
    expect(solved.fuelRequired.curiosity).toBe(5e13);
  });
});
