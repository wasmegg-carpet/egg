import { computed, ref, shallowRef } from 'vue';

import {
  ei,
  fixOldShipsConfig,
  fuelTankSizes,
  getArtifactTierPropsFromId,
  getCraftingLevelFromXp,
  getLocalStorage,
  Inventory,
  isOldShipsConfig,
  isShipsConfig,
  parseDurationDays,
  perfectShipsConfig,
  setLocalStorage,
  ShipsConfig,
  spaceshipList,
} from 'lib';

import Spaceship = ei.MissionInfo.Spaceship;

import {
  ExtrasConfig,
  isExtrasConfig,
  isMissionFilters,
  isOverrideFlags,
  MissionFilters,
  newExtras,
  newMissionFilters,
  newOverrides,
  OverrideFlags,
} from './schema';
import { formatBudgetValue, normalizeBudgetInput, parseBudgetInput } from '@/store/budget-input';
import { isEffortLevel, type EffortLevel } from 'lib/mission-optimizer/effort';
import { clampTankLevel } from 'lib/mission-optimizer/fueling';
import { readPlayerData } from 'lib/mission-optimizer/player-data';
import {
  normalizeScheduleSettings,
  scheduleArgsOf,
  type ScheduleArgs,
  type ScheduleSettings,
} from 'lib/mission-optimizer/schedule-settings';
export type { ExtrasConfig, MissionFilters, OverrideFlags } from './schema';

export const CONFIG_LOCALSTORAGE_KEY = 'config';
export const OVERRIDES_LOCALSTORAGE_KEY = 'overrides';
export const EXTRAS_LOCALSTORAGE_KEY = 'extras';
export const MISSION_FILTERS_LOCALSTORAGE_KEY = 'mission_filters';
// EID whose save the manual (override) values were last seeded from.
export const SEEDED_EID_LOCALSTORAGE_KEY = 'seeded_eid';

// config is persisted through a watch in App.vue.
export const config = ref(loadConfig());
export const configModalOpen = ref(false);

export function setEpicResearchFTLLevel(level: number): void {
  config.value.epicResearchFTLLevel = level;
}

export function setEpicResearchZerogLevel(level: number): void {
  config.value.epicResearchZerogLevel = level;
}

export function setShipLevel(ship: ei.MissionInfo.Spaceship, level: number): void {
  config.value.shipLevels[ship] = level;
}

export function setShipVisibility(ship: ei.MissionInfo.Spaceship, visible: boolean): void {
  config.value.shipVisibility[ship] = visible;
}

export const overrides = ref<OverrideFlags>(loadOverrides());
export const playerOverridesModalOpen = ref(false);

export function setOverrideCraftingLevel(b: boolean): void {
  overrides.value.craftingLevel = b;
}

export function setOverridePreviousCrafts(b: boolean): void {
  overrides.value.previousCrafts = b;
}

export function setOverrideFTL(b: boolean): void {
  overrides.value.epicResearchFTLLevel = b;
}

export function setOverrideZerog(b: boolean): void {
  overrides.value.epicResearchZerogLevel = b;
}

export function setOverrideShipLevel(ship: Spaceship, b: boolean): void {
  overrides.value.shipLevels[ship] = b;
}

export function setOverrideShipVisibility(ship: Spaceship, b: boolean): void {
  overrides.value.shipVisibility[ship] = b;
}

export function takeControlOfAllShips(): void {
  for (const s of spaceshipList) {
    overrides.value.shipLevels[s] = true;
    overrides.value.shipVisibility[s] = true;
  }
}

export function releaseControlOfAllShips(): void {
  for (const s of spaceshipList) {
    overrides.value.shipLevels[s] = false;
    overrides.value.shipVisibility[s] = false;
  }
}

export function setOverrideTankLevel(b: boolean): void {
  overrides.value.tankLevel = b;
}

export const extras = ref<ExtrasConfig>(loadExtras());

export function setCraftingLevel(level: number): void {
  extras.value.craftingLevel = level;
}

export function setPreviousCraftCount(count: number): void {
  extras.value.previousCrafts = count;
}

export function setTankLevel(level: number): void {
  extras.value.tankLevel = clampTankLevel(level);
}

// Player data loaded from a save. Never persisted.
export const playerShipsConfig = ref<ShipsConfig | null>(null);
export const playerInventory = shallowRef<Inventory | null>(null);
export const playerTotalCraftingXp = ref<number | null>(null);
export const playerTankLevel = ref<number | null>(null);
// What is stocked in the virtue tank right now, per egg. Null when the save carries no
// readable tank, which is what makes the per-egg budget mode unavailable rather than
// silently budgeting against four zeroes.
export const playerTankFuels = shallowRef<Map<ei.Egg, number> | null>(null);
// Golden eggs the player can actually spend: lifetime earned less lifetime spent.
export const playerGoldenEggs = ref<number | null>(null);

// Set by ArtifactMissionOptimizer; read by the settings UI.
export const currentOptimizerArtifactIds = ref<string[]>([]);

// What the tank selector is aimed at. Module state rather than a ref in Main.vue because `/tank/:ids`
// is read into it and then replaced away, which remounts the view that read it.
export const tankTargets = ref<string[]>([]);

export const playerCraftingLevel = computed<number | null>(() => {
  const xp = playerTotalCraftingXp.value;
  if (xp == null) return null;
  return getCraftingLevelFromXp(xp).level;
});

export const playerPreviousCraftsByArtifact = computed<Map<string, number>>(() => {
  const counts = new Map<string, number>();
  const inv = playerInventory.value;
  if (!inv) return counts;
  for (const id of currentOptimizerArtifactIds.value) {
    const props = getArtifactTierPropsFromId(id);
    counts.set(id, inv.getItem({ name: props.afx_id, level: props.afx_level }).crafted);
  }
  return counts;
});

// The first target's count, used to seed the manual value.
export const playerPreviousCrafts = computed<number | null>(() => {
  const id = currentOptimizerArtifactIds.value[0];
  if (id === undefined) return null;
  return playerPreviousCraftsByArtifact.value.get(id) ?? null;
});

export const effectiveCraftingLevel = computed<number>(() => {
  const player = playerCraftingLevel.value;
  if (player == null) return extras.value.craftingLevel;
  return overrides.value.craftingLevel ? extras.value.craftingLevel : player;
});

// undefined means every target uses its own crafted count from the save.
export const effectivePreviousCraftsOverride = computed<number | undefined>(() => {
  if (!playerInventory.value) return extras.value.previousCrafts;
  return overrides.value.previousCrafts ? extras.value.previousCrafts : undefined;
});

export const effectiveTankLevel = computed<number>(() => {
  const player = playerTankLevel.value;
  return clampTankLevel(player === null || overrides.value.tankLevel ? extras.value.tankLevel : player);
});

// The pooled capacity the optimizer budgets against.
export const effectiveFuelTankCapacity = computed<number>(() => fuelTankSizes[effectiveTankLevel.value]);

export const effectiveConfig = computed<ShipsConfig>(() => {
  const player = playerShipsConfig.value;
  if (!player) return config.value;
  const o = overrides.value;
  const shipLevels = { ...player.shipLevels };
  const shipVisibility = { ...player.shipVisibility };
  for (const s of spaceshipList) {
    if (o.shipLevels[s]) shipLevels[s] = config.value.shipLevels[s];
    if (o.shipVisibility[s]) shipVisibility[s] = config.value.shipVisibility[s];
  }
  return {
    ...player,
    epicResearchFTLLevel: o.epicResearchFTLLevel ? config.value.epicResearchFTLLevel : player.epicResearchFTLLevel,
    epicResearchZerogLevel: o.epicResearchZerogLevel
      ? config.value.epicResearchZerogLevel
      : player.epicResearchZerogLevel,
    shipLevels,
    shipVisibility,
    showNodata: config.value.showNodata,
    targets: config.value.targets,
  };
});

function seedOverrideValuesFromPlayerData(): void {
  const player = playerShipsConfig.value;
  if (player) {
    config.value.epicResearchFTLLevel = player.epicResearchFTLLevel;
    config.value.epicResearchZerogLevel = player.epicResearchZerogLevel;
    config.value.shipLevels = { ...player.shipLevels };
    config.value.shipVisibility = { ...player.shipVisibility };
  }
  if (playerCraftingLevel.value !== null) {
    extras.value.craftingLevel = playerCraftingLevel.value;
  }
  // Per-artifact, so only available while the optimizer is open.
  if (playerPreviousCrafts.value !== null) {
    extras.value.previousCrafts = playerPreviousCrafts.value;
  }
  if (playerTankLevel.value !== null) {
    extras.value.tankLevel = playerTankLevel.value;
  }
}

export function setPlayerData(backup: ei.IBackup): void {
  const data = readPlayerData(backup);
  // A partial save cannot replace the previous player's data, and leaving that data in place would pair it
  // with the new player's id. Drop it instead.
  if (!data) {
    clearPlayerData();
    return;
  }

  // targets and showNodata aren't in the backup; keep the user's settings
  playerShipsConfig.value = {
    ...data.shipsConfig,
    targets: config.value.targets,
    showNodata: config.value.showNodata,
  };
  playerInventory.value = data.inventory;
  playerTotalCraftingXp.value = data.totalCraftingXp;
  playerTankLevel.value = data.tankLevel;
  playerTankFuels.value = data.tankFuels;
  playerGoldenEggs.value = data.goldenEggs;

  // The cap tracks the save's balance for as long as it is off, so ticking it on means "what I can
  // afford right now". Once on the value is the user's, and reloading a save leaves it be.
  if (!missionFilters.value.maxGoldenEggCostEnabled) {
    craftingDraft.value = null;
    missionFilters.value.maxGoldenEggCost = data.goldenEggs;
  }

  const eid = backup.eiUserId;
  if (eid && getLocalStorage(SEEDED_EID_LOCALSTORAGE_KEY) !== eid) {
    seedOverrideValuesFromPlayerData();
    setLocalStorage(SEEDED_EID_LOCALSTORAGE_KEY, eid);
  }
}

export function clearPlayerData(): void {
  playerShipsConfig.value = null;
  playerInventory.value = null;
  playerTotalCraftingXp.value = null;
  playerTankLevel.value = null;
  playerTankFuels.value = null;
  playerGoldenEggs.value = null;
}

export function loadConfig(): ShipsConfig {
  const str = getLocalStorage(CONFIG_LOCALSTORAGE_KEY);
  if (!str) {
    return perfectShipsConfig;
  }
  let storedConfig: unknown;
  try {
    storedConfig = JSON.parse(str);
  } catch (err) {
    console.warn(`error parsing config: ${err}`);
    return perfectShipsConfig;
  }
  if (isShipsConfig(storedConfig)) {
    return storedConfig;
  } else if (isOldShipsConfig(storedConfig)) {
    return fixOldShipsConfig(storedConfig);
  } else {
    return perfectShipsConfig;
  }
}

export function persistConfig() {
  setLocalStorage(CONFIG_LOCALSTORAGE_KEY, JSON.stringify(config.value));
}

export function configWithCustomShipLevel(ship: ei.MissionInfo.Spaceship, level: number): ShipsConfig {
  const shipLevels = { ...config.value.shipLevels };
  shipLevels[ship] = level;
  return {
    ...config.value,
    shipLevels,
  };
}

export function openConfigModal(): void {
  configModalOpen.value = true;
}

export function closeConfigModal(): void {
  configModalOpen.value = false;
}

export function openPlayerOverridesModal(): void {
  playerOverridesModalOpen.value = true;
}

export function closePlayerOverridesModal(): void {
  playerOverridesModalOpen.value = false;
}

export function loadOverrides(): OverrideFlags {
  const str = getLocalStorage(OVERRIDES_LOCALSTORAGE_KEY);
  if (!str) return newOverrides();
  try {
    const parsed: unknown = JSON.parse(str);
    if (isOverrideFlags(parsed)) {
      return {
        ...parsed,
        tankLevel: parsed.tankLevel ?? false,
      };
    }
  } catch (err) {
    console.warn(`error parsing overrides: ${err}`);
  }
  return newOverrides();
}

export function persistOverrides(): void {
  setLocalStorage(OVERRIDES_LOCALSTORAGE_KEY, JSON.stringify(overrides.value));
}

export function loadExtras(): ExtrasConfig {
  const str = getLocalStorage(EXTRAS_LOCALSTORAGE_KEY);
  if (!str) return newExtras(fuelTankSizes.length - 1);
  try {
    const parsed: unknown = JSON.parse(str);
    if (isExtrasConfig(parsed)) {
      return {
        ...parsed,
        tankLevel: clampTankLevel(parsed.tankLevel ?? fuelTankSizes.length - 1),
      };
    }
  } catch (err) {
    console.warn(`error parsing extras: ${err}`);
  }
  return newExtras(fuelTankSizes.length - 1);
}

export function persistExtras(): void {
  setLocalStorage(EXTRAS_LOCALSTORAGE_KEY, JSON.stringify(extras.value));
}

export const missionFilters = ref<MissionFilters>(loadMissionFilters());

// The per-egg budget the optimizer should use, or null to budget against tank capacity.
// The single gate for the whole feature: the mode needs both the flag and a save with a
// readable tank, so a flag persisted from an earlier session with no save loaded now
// falls back on its own. `playerTankFuels` is a shallowRef, so the Map posted to the optimizer
// worker is a plain Map that structured clone can read.
export const effectiveFuelByEggCapacity = computed<Map<ei.Egg, number> | null>(() => {
  if (!missionFilters.value.fuelFromTankContents) return null;
  return playerTankFuels.value;
});

export function setFuelFromTankContents(enabled: boolean): void {
  missionFilters.value.fuelFromTankContents = enabled;
}

export function setEffort(level: EffortLevel): void {
  missionFilters.value.effort = level;
}

export function setMaxGoldenEggCostEnabled(enabled: boolean): void {
  // A draft outliving "off" would come back on tick in place of the balance the field now tracks,
  // and only until the next reload drops it.
  if (!enabled) craftingDraft.value = null;
  missionFilters.value.maxGoldenEggCostEnabled = enabled;
}

export const effectiveWaitTimeSeconds = computed<number>(() => parseDurationDays(missionFilters.value.waitTimeDays));

// 'custom' caps every launch together at the typed total; 'unlimited' leaves the budget out.
export type GemCostMode = 'custom' | 'unlimited';

// Drafts live outside numeric persisted filters so invalid text cannot silently reuse a cap.
const gemDraft = ref<string | null>(null);
const craftingDraft = ref<string | null>(null);
export const gemCostMode = computed<GemCostMode>(() =>
  missionFilters.value.gemBudgetEnabled ? 'custom' : 'unlimited'
);
export const gemCostInput = computed(() => gemDraft.value ?? formatBudgetValue(missionFilters.value.gemBudget));
export const craftingCostInput = computed(
  () => craftingDraft.value ?? formatBudgetValue(missionFilters.value.maxGoldenEggCost)
);

export function setGemCostMode(mode: GemCostMode): void {
  missionFilters.value.gemBudgetEnabled = mode === 'custom';
}
export function setGemCostInput(raw: string): void {
  const value = parseBudgetInput(raw);
  if (Number.isFinite(value)) missionFilters.value.gemBudget = value;
  gemDraft.value = raw;
}
export function setCraftingCostInput(raw: string): void {
  const value = parseBudgetInput(raw);
  if (Number.isFinite(value)) missionFilters.value.maxGoldenEggCost = value;
  craftingDraft.value = raw;
}
// Blur normalization rewrites only what was typed. With no draft the field shows the stored cap
// rounded for display, and writing that back would replace the cap with its rounding.
export function normalizeGemCostDraft(): void {
  if (gemDraft.value !== null) setGemCostInput(normalizeBudgetInput(gemDraft.value));
}
export function normalizeCraftingCostDraft(): void {
  if (craftingDraft.value !== null) setCraftingCostInput(normalizeBudgetInput(craftingDraft.value));
}
// A field shows four significant figures; a cap nobody has typed over is still enforced to the digit.
export const effectiveGemBudget = computed<number | undefined>(() => {
  if (gemCostMode.value !== 'custom') return undefined;
  return gemDraft.value === null ? missionFilters.value.gemBudget : parseBudgetInput(gemDraft.value);
});
export const effectiveCraftingBudget = computed<number | undefined>(() => {
  if (!missionFilters.value.maxGoldenEggCostEnabled) return undefined;
  return craftingDraft.value === null ? missionFilters.value.maxGoldenEggCost : parseBudgetInput(craftingDraft.value);
});
export const gemCostInvalid = computed(
  () => gemCostMode.value === 'custom' && !Number.isFinite(effectiveGemBudget.value)
);
export const craftingCostInvalid = computed(
  () => missionFilters.value.maxGoldenEggCostEnabled && !Number.isFinite(effectiveCraftingBudget.value)
);
export const costBudgetsValid = computed(() => !gemCostInvalid.value && !craftingCostInvalid.value);

// Non-finite is dropped rather than clamped: `Math.max(0, NaN)` is NaN, and a NaN or Infinity capacity
// is not a usable cap (`normalizeProblem` throws on it), so the setter keeps the previous value.
export function setMaxGoldenEggCost(cost: number): void {
  if (!Number.isFinite(cost)) return;
  craftingDraft.value = null;
  missionFilters.value.maxGoldenEggCost = Math.max(0, cost);
}

export function setWaitTimeDays(v: string): void {
  missionFilters.value.waitTimeDays = v;
}

export function setScheduleSettings(settings: ScheduleSettings): void {
  missionFilters.value = { ...missionFilters.value, ...normalizeScheduleSettings(settings) };
}

// Sleep and the 2x capacity event as the solve is asked them, or null while the event's "time left" is not a
// duration.
export const effectiveScheduleArgs = computed<ScheduleArgs | null>(() => scheduleArgsOf(missionFilters.value));
export const scheduleInvalid = computed(() => effectiveScheduleArgs.value === null);

export function loadMissionFilters(): MissionFilters {
  const str = getLocalStorage(MISSION_FILTERS_LOCALSTORAGE_KEY);
  if (!str) return newMissionFilters();
  try {
    const parsed: unknown = JSON.parse(str);
    if (isMissionFilters(parsed)) {
      const defaults = newMissionFilters();
      return {
        effort: isEffortLevel(parsed.effort) ? parsed.effort : defaults.effort,
        gemBudgetEnabled: parsed.gemBudgetEnabled ?? defaults.gemBudgetEnabled,
        gemBudget: parsed.gemBudget ?? defaults.gemBudget,
        maxGoldenEggCostEnabled: parsed.maxGoldenEggCostEnabled ?? defaults.maxGoldenEggCostEnabled,
        maxGoldenEggCost: parsed.maxGoldenEggCost ?? defaults.maxGoldenEggCost,
        waitTimeDays: parsed.waitTimeDays ?? defaults.waitTimeDays,
        fuelFromTankContents: parsed.fuelFromTankContents ?? defaults.fuelFromTankContents,
        ...normalizeScheduleSettings(parsed),
      };
    }
  } catch (err) {
    console.warn(`error parsing mission filters: ${err}`);
  }
  return newMissionFilters();
}

export function persistMissionFilters(): void {
  setLocalStorage(MISSION_FILTERS_LOCALSTORAGE_KEY, JSON.stringify(missionFilters.value));
}
