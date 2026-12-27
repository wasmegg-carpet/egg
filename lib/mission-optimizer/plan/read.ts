// Read Humility visits and their budgets from the ascension planner's action snapshots.
// Earnings use the visit and pre-arrival snapshots; see earningsRateOf.

import { ei } from '../../index';

import {
  AP_FTL_RESEARCH_ID,
  AP_ZEROG_RESEARCH_ID,
  NON_HUMILITY_EGG_IDS,
  type PlanSave,
  type PlanSaveAction,
} from './schema';

export interface HumilityVisit {
  // The id of the action that entered Humility, which is how the planner finds the visit again to stage into.
  visitId: string;
  visitIndex: number;
  label: string;

  // Time the plan spends on Humility after arriving. Zero is normal and means the plan has
  // nothing scheduled there yet.
  plannedDurationSeconds: number;

  // Per-egg fuel banked in the tank on arrival, Humility excluded.
  fuelByEgg: Map<ei.Egg, number>;
  tankLevel: number;
  // What the plan holds the moment it lands on Humility, which is nothing: shifting zeroes the
  // bank. Everything the visit has to spend is therefore earned during it.
  bankValue: number;
  // The rate the farm runs at on Humility, not the rate at the instant of arrival. See
  // `earningsRateOf`.
  earningsPerSecond: number;

  epicResearchFTLLevel: number;
  epicResearchZerogLevel: number;
}

export class PlanSaveError extends Error {}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null;
}

// The planner always holds these as concrete non-negative numbers; a missing or unreadable one is a
// corrupt plan, not a state it can legitimately be in. Coercing it to zero was the bug this
// guards against: a ship priced against a silently-zeroed bank or duration looks the same as a
// visit with nothing to spend, with no message telling the player their plan is damaged.
function requireNumber(value: unknown, field: string, actionId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new PlanSaveError(`Action "${actionId}" has an invalid ${field}.`);
  }
  return value;
}

function secondsOf(action: PlanSaveAction): number {
  return requireNumber(action.totalTimeSeconds, 'totalTimeSeconds', action.id);
}

// Shifting resets population to one. Estimate refilled-farm earnings from the maximum
// across the visit and the pre-shift snapshot, including visits with no missions yet.
function earningsRateOf(action: PlanSaveAction | undefined): number {
  // `action` is genuinely absent, not malformed, when the plan opens straight onto Humility and
  // there is no prior action to read a rate from.
  if (!action?.endState) return 0;
  return Math.max(
    requireNumber(action.endState.onlineEarnings, 'onlineEarnings', action.id),
    requireNumber(action.endState.offlineEarnings, 'offlineEarnings', action.id)
  );
}

function fuelByEggOf(action: PlanSaveAction): Map<ei.Egg, number> {
  const amounts = action.endState.fuelTankAmounts;
  const fuels = new Map<ei.Egg, number>();
  for (const [egg, id] of NON_HUMILITY_EGG_IDS) {
    fuels.set(id, requireNumber(isRecord(amounts) ? amounts[egg] : undefined, `fuelTankAmounts.${egg}`, action.id));
  }
  return fuels;
}

export function sliceHumilityVisits(save: PlanSave): HumilityVisit[] {
  const ftl = save.initialState.epicResearchLevels?.[AP_FTL_RESEARCH_ID] ?? 0;
  // AP has no epic-research action, so epic research is fixed for the whole plan and reading it
  // off the initial state is right at every visit. `store_fuel` / `remove_fuel` do exist, which
  // is why the tank is read per visit instead.
  const zerog = save.initialState.epicResearchLevels?.[AP_ZEROG_RESEARCH_ID] ?? 0;

  const visits: HumilityVisit[] = [];
  let current: HumilityVisit | null = null;
  let previous: PlanSaveAction | undefined;

  for (const action of save.actions) {
    const onHumility = action?.endState?.currentEgg === 'humility';

    if (onHumility && current === null) {
      const index = visits.length;
      current = {
        visitId: action.id,
        visitIndex: index,
        label: `Humility #${index + 1}`,
        plannedDurationSeconds: 0,
        fuelByEgg: fuelByEggOf(action),
        tankLevel: requireNumber(action.endState.tankLevel, 'tankLevel', action.id),
        bankValue: requireNumber(action.endState.bankValue, 'bankValue', action.id),
        earningsPerSecond: Math.max(earningsRateOf(action), earningsRateOf(previous)),
        epicResearchFTLLevel: ftl,
        epicResearchZerogLevel: zerog,
      };
      visits.push(current);
    } else if (onHumility && current !== null) {
      // Time the plan already spends on Humility after arriving. The departing shift is not part
      // of the run and so is not counted.
      current.plannedDurationSeconds += secondsOf(action);
      current.earningsPerSecond = Math.max(current.earningsPerSecond, earningsRateOf(action));
    } else if (!onHumility) {
      current = null;
    }

    // Read whatever the egg, so a damaged duration anywhere is reported rather than skipped.
    secondsOf(action);
    previous = action;
  }

  return visits;
}

// What the visit has to spend on ships, all of them together: the arrival bank plus earnings over the
// chosen duration.
export function gemBudgetFor(visit: HumilityVisit, durationSeconds: number): number {
  const seconds = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  return visit.bankValue + visit.earningsPerSecond * seconds;
}
