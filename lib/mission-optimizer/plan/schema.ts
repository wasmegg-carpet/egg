// What the mission optimizer reads off an ascension planner plan, and the answer the planner stages back into it.
// Ships and durations cross as enum names because the planner's duration numbers differ from protobuf's
// (planner EPIC = 3, protobuf EPIC = 2). Targets use the shared numeric ei.ArtifactSpec.Name.

import { ei } from '../../index';

export type VirtueEgg = 'curiosity' | 'integrity' | 'humility' | 'resilience' | 'kindness';

// No humility key: `makeLaunchOption` in problem-inputs.ts strips it from every mission's cost.
// The planner re-derives it from its own table when staging.
export const NON_HUMILITY_EGG_IDS: ReadonlyArray<readonly [VirtueEgg, ei.Egg]> = [
  ['curiosity', ei.Egg.CURIOSITY],
  ['integrity', ei.Egg.INTEGRITY],
  ['resilience', ei.Egg.RESILIENCE],
  ['kindness', ei.Egg.KINDNESS],
];

// ---------------------------------------------------------------------------
// A plan, narrowed to what the reader looks at
// ---------------------------------------------------------------------------

export interface PlanSaveEndState {
  tankLevel: number;
  fuelTankAmounts: Partial<Record<VirtueEgg, number>>;
  bankValue: number;
  onlineEarnings: number;
  offlineEarnings: number;
  currentEgg: VirtueEgg;
}

export interface PlanSaveAction {
  id: string;
  type: string;
  totalTimeSeconds: number;
  payload?: unknown;
  endState: PlanSaveEndState;
}

export interface PlanSave {
  initialState: {
    epicResearchLevels: Record<string, number>;
  };
  actions: PlanSaveAction[];
}

// The planner's epic research ids, as they appear in `initialState.epicResearchLevels`.
export const AP_FTL_RESEARCH_ID = 'afx_mission_time';
export const AP_ZEROG_RESEARCH_ID = 'afx_mission_capacity';

// ---------------------------------------------------------------------------
// A solved visit, as staged
// ---------------------------------------------------------------------------

// One launch line. Aggregated on (ship, duration, targetAfxId, doubled): targeting is a first-class axis
// of the optimizer's model, so a `{ship, duration, count}` triple cannot express its answer.
export interface HumilityMissionsLaunch {
  ship: string; // ei.MissionInfo.Spaceship name
  duration: string; // ei.MissionInfo.DurationType name
  targetAfxId: ei.ArtifactSpec.Name;
  count: number;
  // Launched inside a 2x mission capacity event, so each brings home twice the loot. Absent on a 1x line: the same
  // mission flown at both capacities is two lines, one with the marker and one without.
  doubled?: true;
}

export interface HumilityMissionsVisit {
  // The id of the action that entered Humility. For a plan that starts on Humility, the `start_ascension` id.
  visitId: string;
  label: string;

  launches: HumilityMissionsLaunch[];

  // Wall-clock seconds from the first launch until the busiest slot's last ship is back, which is how long
  // the planner waits the visit out. On a plan made around a sleep window it is read off the day-by-day calendar and
  // so counts the nights, and the hours a ship that landed overnight waited for the player to wake.
  makespanSeconds: number;
  // No humility key. The planner derives all five figures from its own table and treats these four as a cross-check.
  fuelRequired: Partial<Record<VirtueEgg, number>>;
  // What every launch costs together.
  gemCost: number;
}

// ---------------------------------------------------------------------------
// Enum names
// ---------------------------------------------------------------------------

export function spaceshipEnumName(ship: ei.MissionInfo.Spaceship): string {
  const name = ei.MissionInfo.Spaceship[ship];
  if (name === undefined) throw new Error(`unknown spaceship ${ship}`);
  return name;
}

export function durationEnumName(duration: ei.MissionInfo.DurationType): string {
  const name = ei.MissionInfo.DurationType[duration];
  if (name === undefined) throw new Error(`unknown duration type ${duration}`);
  return name;
}
