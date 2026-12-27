// Persisted config shapes, defaults, and the type guards that validate localStorage values.
// Free of side effects at import time, so it can be unit tested under node.

import { virtueShipGemCosts, ei } from 'lib';
import { isEffortLevel, type EffortLevel } from 'lib/mission-optimizer/effort';
import {
  newScheduleSettings,
  scheduleSettingsFieldsValid,
  type ScheduleSettings,
} from 'lib/mission-optimizer/schedule-settings';

type Spaceship = ei.MissionInfo.Spaceship;

// Per-field flags: true means use the manual config value instead of the
// value from player data.
export interface OverrideFlags {
  craftingLevel: boolean;
  previousCrafts: boolean;
  epicResearchFTLLevel: boolean;
  epicResearchZerogLevel: boolean;
  shipLevels: Partial<Record<Spaceship, boolean>>;
  shipVisibility: Partial<Record<Spaceship, boolean>>;
  tankLevel: boolean;
}

export function newOverrides(): OverrideFlags {
  return {
    craftingLevel: false,
    previousCrafts: false,
    epicResearchFTLLevel: false,
    epicResearchZerogLevel: false,
    shipLevels: {},
    shipVisibility: {},
    tankLevel: false,
  };
}

export function isOverrideFlags(x: unknown): x is OverrideFlags {
  if (!x || typeof x !== 'object') return false;
  const o = x as OverrideFlags;
  return (
    typeof o.previousCrafts === 'boolean' &&
    typeof o.craftingLevel === 'boolean' &&
    typeof o.epicResearchFTLLevel === 'boolean' &&
    typeof o.epicResearchZerogLevel === 'boolean' &&
    typeof o.shipLevels === 'object' &&
    o.shipLevels !== null &&
    typeof o.shipVisibility === 'object' &&
    o.shipVisibility !== null &&
    (o.tankLevel === undefined || typeof o.tankLevel === 'boolean')
  );
}

// Manual values that aren't part of ShipsConfig, persisted alongside config
// and overrides.
export interface ExtrasConfig {
  craftingLevel: number;
  previousCrafts: number;
  tankLevel: number;
}

export function newExtras(maxTankLevel: number): ExtrasConfig {
  return { craftingLevel: 30, previousCrafts: 0, tankLevel: maxTankLevel };
}

export function isExtrasConfig(x: unknown): x is ExtrasConfig {
  if (!x || typeof x !== 'object') return false;
  const e = x as ExtrasConfig;
  return (
    typeof e.craftingLevel === 'number' &&
    typeof e.previousCrafts === 'number' &&
    (e.tankLevel === undefined || typeof e.tankLevel === 'number')
  );
}

export const DEFAULT_WAIT_TIME_DAYS = '30';

// Golden egg budget used when no save has been loaded to seed one from. Only
// ever seen by a player planning without player data, since `setPlayerData`
// overwrites it with the real balance while the cap is off.
export const DEFAULT_MAX_GOLDEN_EGG_COST = 1e7;

export interface MissionFilters extends ScheduleSettings {
  effort: EffortLevel;
  // Gems every launch of the plan may cost together, at the prices ships have on the Egg of Humility. Saved filters
  // from before this was a total carry `maxGemCost`, the most one ship could cost. No total follows from that, so it
  // is not read and the budget starts off.
  gemBudgetEnabled: boolean;
  gemBudget: number;
  // Golden eggs the plan's crafts may cost in total. Off by default; while off
  // the value tracks the loaded save's balance.
  maxGoldenEggCostEnabled: boolean;
  maxGoldenEggCost: number;
  // Time budget, stored as typed (e.g. '30', '12d12h') and parsed at use.
  waitTimeDays: string;
  // Budget the plan against the fuel sitting in the tank right now, egg by egg,
  // instead of against what the tank could hold. Needs a save to mean anything, so
  // `effectiveFuelByEggCapacity` ignores it when there is none. Leaving it on across
  // a reload without player data degrades to the tank-capacity budget by itself.
  fuelFromTankContents: boolean;
}

export function newMissionFilters(): MissionFilters {
  return {
    effort: 'medium',
    gemBudgetEnabled: false,
    gemBudget: virtueShipGemCosts[ei.MissionInfo.Spaceship.ATREGGIES],
    maxGoldenEggCostEnabled: false,
    maxGoldenEggCost: DEFAULT_MAX_GOLDEN_EGG_COST,
    waitTimeDays: DEFAULT_WAIT_TIME_DAYS,
    fuelFromTankContents: false,
    ...newScheduleSettings(),
  };
}

export function isMissionFilters(x: unknown): x is MissionFilters {
  if (!x || typeof x !== 'object') return false;
  const m = x as MissionFilters;
  return (
    (m.effort === undefined || isEffortLevel(m.effort)) &&
    // Finite and non-negative, not merely numbers: `normalizeProblem` throws on any other capacity (there is no
    // "no cap" reading of one), so values that fail this are rejected here.
    (m.gemBudgetEnabled === undefined || typeof m.gemBudgetEnabled === 'boolean') &&
    (m.gemBudget === undefined || (Number.isFinite(m.gemBudget) && m.gemBudget >= 0)) &&
    (m.maxGoldenEggCost === undefined || (Number.isFinite(m.maxGoldenEggCost) && m.maxGoldenEggCost >= 0)) &&
    (m.waitTimeDays === undefined || typeof m.waitTimeDays === 'string') &&
    (m.fuelFromTankContents === undefined || typeof m.fuelFromTankContents === 'boolean') &&
    scheduleSettingsFieldsValid(m)
  );
}
