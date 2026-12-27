// Project a solved visit into what the ascension planner stages: whole launches by enum name, the fuel and
// gems they take and how long they keep the slots.

import { ei } from '../../index';

import { launchTotals } from '../optimizer-views';
import type { OptimizerSolution } from '../types';

import type { HumilityVisit } from './read';
import {
  durationEnumName,
  type HumilityMissionsLaunch,
  type HumilityMissionsVisit,
  NON_HUMILITY_EGG_IDS,
  spaceshipEnumName,
  type VirtueEgg,
} from './schema';

const EGG_NAME_BY_ID = new Map<ei.Egg, VirtueEgg>(NON_HUMILITY_EGG_IDS.map(([name, id]) => [id, name]));

// One row per mission, target and capacity, totalled across daytime and overnight launches: the ascension planner
// flies them alike, so there is no overnight split and no night counts. A doubled launch keeps its own
// row, marked, because it brings home twice as much.
function launchesOf(solution: OptimizerSolution): { launches: HumilityMissionsLaunch[]; gemCost: number } {
  // Its own order (ship, duration, target, 1x before doubled), not the card's doubled-first one: launches are staged
  // in this order, and a plan card's sort is not the plan's to change.
  const lines = launchTotals(solution, { byOvernight: false }).sort(
    (a, b) =>
      a.ship.shipType - b.ship.shipType ||
      a.ship.durationType - b.ship.durationType ||
      a.targetAfxId - b.targetAfxId ||
      Number(a.doubled) - Number(b.doubled)
  );
  const launches = lines.map(line => ({
    ship: spaceshipEnumName(line.ship.shipType),
    duration: durationEnumName(line.ship.durationType),
    targetAfxId: line.targetAfxId,
    count: line.numShipsLaunched,
    // Absent rather than false on a 1x launch, so a plan without an event carries no marker at all.
    ...(line.doubled && { doubled: true as const }),
  }));
  const gemCost = lines.reduce((total, line) => total + line.ship.virtueGemCost * line.numShipsLaunched, 0);
  return { launches, gemCost };
}

function fuelRequiredOf(solution: OptimizerSolution): Partial<Record<VirtueEgg, number>> {
  const fuel: Partial<Record<VirtueEgg, number>> = {};
  for (const [egg, amount] of solution.fuelByEgg) {
    const name = EGG_NAME_BY_ID.get(egg);
    // Humility never appears here, per `makeLaunchOption` in problem-inputs.ts. AP re-derives all five
    // figures from its own table and treats these as a cross-check, so an unexpected key here would be
    // a claim rather than a correction.
    if (name === undefined) continue;
    fuel[name] = (fuel[name] ?? 0) + amount;
  }
  for (const [name] of NON_HUMILITY_EGG_IDS) {
    fuel[name] ??= 0;
  }
  return fuel;
}

export function projectSolvedVisit(args: { visit: HumilityVisit; solution: OptimizerSolution }): HumilityMissionsVisit {
  const { visit, solution } = args;
  const { launches, gemCost } = launchesOf(solution);
  return {
    visitId: visit.visitId,
    label: visit.label,
    launches,
    makespanSeconds: solution.timeUnitsUsed,
    fuelRequired: fuelRequiredOf(solution),
    gemCost,
  };
}
