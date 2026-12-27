// The planner's half of what the mission optimizer hands it: launches by enum name, fuel, and where they go. Reads the
// fixtures `wasmegg/artifact-explorer/tests/unit/plan-visits.spec.ts` checks from the optimizer's side.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  fuelDrift,
  fuelShortfalls,
  HumilityMissionsError,
  humilityVisitInsertIndex,
  humilityVisitRuns,
  launchSchedule,
  resolveLaunches,
  type HumilityMissionsVisit,
  type ResolvedLaunch,
} from './humilityMissions';
import { launchMissionsExecutor } from 'lib/planners/actions/executors/launchMissions';
import { fuelForLaunches, launchCost } from 'lib/planners/rockets/launches';
import { DurationType, SHIP_INFO, Spaceship, FUEL_REQUIREMENTS } from './missions';
import { VIRTUE_EGGS } from '@/types';
import type { Action, LaunchMissionsPayload } from '@/types';

const FIXTURES = new URL('../../../artifact-explorer/tests/fixtures/', import.meta.url).pathname;

const solvedVisits = () => JSON.parse(readFileSync(FIXTURES + 'solved-visits.json', 'utf8')) as HumilityMissionsVisit[];
// What staging records for a launch, as far as its description reads it.
const launchPayloadOf = (launches: ResolvedLaunch[]): LaunchMissionsPayload => ({
  missions: launches.map(launch => ({ ...launch })),
  totalTimeSeconds: 3600,
  totalMissions: launches.reduce((n, launch) => n + launch.count, 0),
  fuelConsumed: fuelForLaunches(launches),
});
const planSave = JSON.parse(readFileSync(FIXTURES + 'ascension-plan.json', 'utf8')) as { actions: Action[] };

describe("mapping the optimizer's launches onto this app's enums", () => {
  it('reads ships and durations by name, not by number', () => {
    const [visit] = solvedVisits();
    const launches = resolveLaunches(visit);
    expect(launches).toEqual([
      { ship: Spaceship.HENERPRISE, duration: DurationType.LONG, targetAfxId: 25, count: 4 },
      { ship: Spaceship.ATREGGIES, duration: DurationType.EPIC, targetAfxId: 25, count: 9 },
    ]);
  });

  it("does not silently read the protobuf's EPIC as this app's", () => {
    // The collision this seam exists to avoid: the protobuf numbers EPIC 2 and TUTORIAL 3, this
    // app numbers EPIC 3. An answer carrying the integer 3 would mean two different missions.
    expect(DurationType.EPIC).toBe(3);
    const [visit] = solvedVisits();
    const withInteger = { ...visit, launches: [{ ...visit.launches[0], duration: 3 as unknown as string }] };
    expect(() => resolveLaunches(withInteger)).toThrow(HumilityMissionsError);
  });

  it('rejects a duration it cannot plan rather than defaulting one', () => {
    const [visit] = solvedVisits();
    const tutorial = { ...visit, launches: [{ ...visit.launches[0], duration: 'TUTORIAL' }] };
    expect(() => resolveLaunches(tutorial)).toThrow(/TUTORIAL/);
  });

  it('rejects an unknown ship rather than dropping it from the plan', () => {
    const [visit] = solvedVisits();
    const bogus = { ...visit, launches: [{ ...visit.launches[0], ship: 'CHICKEN_TWELVE' }] };
    expect(() => resolveLaunches(bogus)).toThrow(/CHICKEN_TWELVE/);
  });

  it('keeps a doubled line apart from the same mission at 1x, and charges fuel for both', () => {
    const [visit] = solvedVisits();
    const line = visit.launches[0];
    const both = { ...visit, launches: [line, { ...line, count: 2, doubled: true as const }] };
    const launches = resolveLaunches(both);
    expect(launches.map(l => [l.count, l.doubled])).toEqual([
      [line.count, undefined],
      [2, true],
    ]);
    expect('doubled' in launches[0]).toBe(false);
    const single = fuelForLaunches(resolveLaunches({ ...visit, launches: [{ ...line, count: line.count + 2 }] }));
    expect(fuelForLaunches(launches)).toEqual(single);
    expect(launchMissionsExecutor.getEffectDescription(launchPayloadOf(launches))).toMatch(
      /^4× .*, 2× .* at 2× capacity \(/
    );
  });

  it('rejects a count that would launch nothing or a fraction of a ship', () => {
    const [visit] = solvedVisits();
    for (const count of [0, -1, 1.9, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      const bad = { ...visit, launches: [{ ...visit.launches[0], count }] };
      expect(() => resolveLaunches(bad)).toThrow(HumilityMissionsError);
    }
  });
});

describe('fuel', () => {
  it("adds back the Humility the optimizer strips, from this app's own table", () => {
    const [visit] = solvedVisits();
    const ours = fuelForLaunches(resolveLaunches(visit));

    // The answer has no humility key at all; the tank is charged for it here, so staging that
    // copied its figures straight across would under-deduct.
    expect(visit.fuelRequired).not.toHaveProperty('humility');
    const expectedHumility =
      FUEL_REQUIREMENTS[Spaceship.ATREGGIES][DurationType.EPIC].find(r => r.egg === 'humility')!.amount * 9 +
      FUEL_REQUIREMENTS[Spaceship.HENERPRISE][DurationType.LONG].find(r => r.egg === 'humility')!.amount * 4;
    expect(ours.humility).toBe(expectedHumility);
    expect(ours.humility).toBeGreaterThan(0);
  });

  it('agrees with the optimizer on the four eggs it does report', () => {
    // This is the tripwire, and it passing is the claim that the two tables have not drifted.
    for (const visit of solvedVisits()) {
      expect(fuelDrift(visit, fuelForLaunches(resolveLaunches(visit)))).toEqual([]);
    }
  });

  it('reports drift instead of reconciling it', () => {
    const [visit] = solvedVisits();
    const ours = fuelForLaunches(resolveLaunches(visit));
    const drifted = { ...visit, fuelRequired: { ...visit.fuelRequired, curiosity: ours.curiosity * 1.5 } };
    expect(fuelDrift(drifted, ours)).toEqual([
      { egg: 'curiosity', ours: ours.curiosity, theirs: ours.curiosity * 1.5 },
    ]);
  });

  it('does not mistake float noise for drift', () => {
    const [visit] = solvedVisits();
    const ours = fuelForLaunches(resolveLaunches(visit));
    const nudged = { ...visit, fuelRequired: { ...visit.fuelRequired, curiosity: ours.curiosity * (1 + 1e-12) } };
    expect(fuelDrift(nudged, ours)).toEqual([]);
  });
});

describe('finding a visit in the plan', () => {
  const actions = planSave.actions;

  const ids = (plan: Action[]) => humilityVisitRuns(plan).map(run => run.visitId);

  it('keys on the action that entered Humility, the same rule the optimizer slices by', () => {
    expect(ids(actions)).toEqual(['shift_a1b2c3d', 'shift_e5e5e5e']);
    expect(ids([])).toEqual([]);
    // A run is keyed once, not once per action in it.
    expect(ids(actions.slice(0, 3))).toEqual(['shift_a1b2c3d']);
  });

  it('finds every visit the optimizer answered', () => {
    for (const visit of solvedVisits()) expect(ids(actions)).toContain(visit.visitId);
  });

  it('lands the launch at the end of the visit, after what the plan already does there', () => {
    // Visit 1 runs actions 1-2, so its launch goes at 3, before the shift away.
    expect(humilityVisitInsertIndex(actions, 'shift_a1b2c3d')).toBe(3);
    // Visit 2 is the last thing in the plan; its launch goes at the end.
    expect(humilityVisitInsertIndex(actions, 'shift_e5e5e5e')).toBe(actions.length);
    expect(humilityVisitInsertIndex(actions, 'shift_gone')).toBeNull();
  });
});

describe('what staging a visit costs', () => {
  it('stores only what the tank is short of, not the whole requirement', () => {
    const [visit] = solvedVisits();
    const required = fuelForLaunches(resolveLaunches(visit));

    expect(fuelShortfalls(required, required)).toEqual([]);
    expect(fuelShortfalls(required, {})).toEqual(
      VIRTUE_EGGS.filter(egg => required[egg] > 0).map(egg => ({ egg, amount: required[egg] }))
    );
    const half = { ...required, curiosity: required.curiosity / 2 };
    expect(fuelShortfalls(required, half)).toContainEqual({ egg: 'curiosity', amount: required.curiosity / 2 });
  });

  it('schedules the makespan here, because the FTL level it depends on lives here', () => {
    const [visit] = solvedVisits();
    const launches = resolveLaunches(visit);
    const totalShips = launches.reduce((sum, l) => sum + l.count, 0);

    const noFtl = launchSchedule(launches, 0);
    expect(noFtl.totalMissions).toBe(totalShips);
    expect(noFtl.totalSeconds).toBeGreaterThan(0);
    // FTL shortens every flight.
    expect(launchSchedule(launches, 60).totalSeconds).toBeLessThan(noFtl.totalSeconds);
  });

  it("prices the launch from this app's ship prices", () => {
    const [visit] = solvedVisits();
    const launches = resolveLaunches(visit);
    expect(launchCost(launches)).toBe(launches.reduce((cost, l) => cost + SHIP_INFO[l.ship].price * l.count, 0));
    expect(launchCost(launches)).toBeGreaterThan(0);
  });
});
