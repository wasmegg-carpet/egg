/**
 * AAP's shift-saving alternative routes: the same ascension simulated with fewer shifts. They sit in
 * the ascension's variants under their own keys (`twoC`, `deliveryFirst`) and are offered as badges
 * and in the build dropdown, but AAP never picks one by default (`pickVariant`): the player chooses
 * one, as a variant override, for the Soul Eggs the saved shifts don't cost.
 *
 * - Two-C build: C1 K1 I1 R1 C3 H1 K3. Skips C2 and K2; C1 maxes fleet research with no time cap
 *   (normally C2's job), C3 and K3 buy the rest. Saves 2 shifts.
 * - Delivery-first build: C1 K1 I1 R1 C3 K3. Also skips H1: the delivery set H1 would pick with all
 *   research bought is worn from C1, so no earnings set and no swap. Saves 3 shifts.
 *
 * Each route is only simulated for a player whose Clothed TE is at least what a maxed-artifact player
 * has at the route's reference TE (`TWO_C_REFERENCE_TE`, `DELIVERY_FIRST_REFERENCE_TE`), from the
 * shift-saving simulations (scripts/rotationExperiment.ts). Below that the route is reliably far
 * slower, so it isn't worth simulating. The delivery-first build is gated on the Clothed TE of the set
 * it actually wears.
 */
import { calculateClothedTEForSet, getOptimalEarningsSet, getOptimalELRSetFromSource } from 'lib/planners/artifacts/virtue';
import type { EquippedArtifact } from 'lib/planners/artifacts/types';
import { getCommonResearches } from '@/calculations/commonResearch';
import { contextDeliverySource } from '@/auto/loadout/resolve';
import { socketEarningsStones } from '@/auto/loadout';
import { maxedContext } from '@/buildTable/maxedAccount';
import { runAscensionFromC3Variant, runUntilShift } from '@/auto/ascension';
import { c3VariantKey, runC3Variants } from '@/auto/shifts/c3';
import type { EngineState, ShiftSavingOptions, SimulationContext } from '@/engine/types';
import { compareProgress } from '@/auto/deadline';
import type { AscensionSummary } from '@/auto/types';
import type { Action } from '@/types/actions/meta';

import type { AlternativeKey } from './alternativeKeys';
export { ALTERNATIVE_KEYS, ALTERNATIVE_LABELS, isAlternativeKey, type AlternativeKey } from './alternativeKeys';

/** A maxed-artifact player's TE at which each route starts being worth simulating. */
export const TWO_C_REFERENCE_TE = 250;
export const DELIVERY_FIRST_REFERENCE_TE = 380;

/** One alternative route's best build: the fastest to the goal, or the furthest along at the end time. */
export interface AlternativeResult {
  summary: AscensionSummary;
  actions: Action[];
  /** The build it rode: `${sales}-sale` or `${sales}-sale-tier13`, as AAP's own variant keys. */
  variantKey: string;
}

/** Shifts an ascension spends: every shift action (C1 itself isn't one). */
export function shiftCountOf(actions: Action[]): number {
  return actions.filter(a => a.type === 'shift').length;
}

/** Every common research at its max level. */
function allResearchMaxed(): Record<string, number> {
  return Object.fromEntries(getCommonResearches().map(r => [r.id, r.levels]));
}

/**
 * The delivery-first build's set: the delivery set H1 would pick with every research bought (maxed
 * habs and vehicles), worn from C1. Null without a delivery source (no inputs and no backup).
 */
export function deliveryFirstSet(context: SimulationContext, proPermit: boolean): EquippedArtifact[] | null {
  const source = contextDeliverySource(context);
  if (!source) return null;
  return getOptimalELRSetFromSource(source, {
    commonResearch: allResearchMaxed(),
    epicResearchLevels: context.epicResearchLevels,
    colleggtibleModifiers: context.colleggtibleModifiers,
    proPermit,
    assumeMaxHabsVehicles: true,
  });
}

/** The earnings set C1 equips (C1's own choice: the loadout inputs', else the backup's best). */
export function earningsSetOf(context: SimulationContext, proPermit: boolean): EquippedArtifact[] | null {
  if (context.loadoutInputs) return socketEarningsStones(context.loadoutInputs.earnings, context.loadoutInputs.stones);
  if (context.rawBackup) return getOptimalEarningsSet(context.rawBackup, proPermit);
  return null;
}

/** Clothed TE at `te` wearing `set`, with `context`'s colleggtibles and lab upgrade. */
export function clothedTE(set: EquippedArtifact[], te: number, context: SimulationContext, proPermit: boolean): number {
  return calculateClothedTEForSet(set, {
    truthEggs: te,
    colleggtibleModifiers: context.colleggtibleModifiers,
    labUpgradeLevel: context.epicResearchLevels['cheaper_research'] ?? 0,
    proPermit,
  });
}

let thresholds: Record<AlternativeKey, number> | undefined;

/** The Clothed TE each route needs: a maxed-artifact player's at the route's reference TE. */
export function alternativeThresholds(): Record<AlternativeKey, number> {
  if (thresholds) return thresholds;
  const maxed = maxedContext();
  thresholds = {
    twoC: clothedTE(earningsSetOf(maxed, true)!, TWO_C_REFERENCE_TE, maxed, true),
    deliveryFirst: clothedTE(deliveryFirstSet(maxed, true)!, DELIVERY_FIRST_REFERENCE_TE, maxed, true),
  };
  return thresholds;
}

/** The shift-saving options each route runs with (the delivery-first set is resolved per player). */
export function routeOptions(key: AlternativeKey, deliverySet: EquippedArtifact[] | null): ShiftSavingOptions | null {
  if (key === 'twoC') return { skipC2K2: true, c1MaxFleet: true };
  if (!deliverySet) return null;
  return { skipC2K2: true, c1MaxFleet: true, skipH1: true, earningsSetOverride: deliverySet };
}

/** The options `key` runs with for this player, or null when it can't run (no delivery source). */
export function alternativeOptions(key: AlternativeKey, context: SimulationContext, proPermit: boolean): ShiftSavingOptions | null {
  return routeOptions(key, key === 'deliveryFirst' ? deliveryFirstSet(context, proPermit) : null);
}

/** Which routes a player starting an ascension at `startTE` clears the Clothed TE gate for. */
export function eligibleAlternatives(
  startTE: number,
  context: SimulationContext,
  proPermit: boolean
): { key: AlternativeKey; options: ShiftSavingOptions }[] {
  const gate = alternativeThresholds();
  const out: { key: AlternativeKey; options: ShiftSavingOptions }[] = [];
  const earnings = earningsSetOf(context, proPermit);
  if (earnings && clothedTE(earnings, startTE, context, proPermit) >= gate.twoC) {
    out.push({ key: 'twoC', options: routeOptions('twoC', null)! });
  }
  const delivery = deliveryFirstSet(context, proPermit);
  if (delivery && clothedTE(delivery, startTE, context, proPermit) >= gate.deliveryFirst) {
    out.push({ key: 'deliveryFirst', options: routeOptions('deliveryFirst', delivery)! });
  }
  return out;
}

export interface RouteInputs {
  /** The ascension's pre-C1 start state (as AAP passes to `runUntilShift`). */
  startState: EngineState;
  /** AAP's context for the ascension (start time, schedule, loadout inputs). */
  context: SimulationContext;
  /** The prestige's unix start time. */
  startTime: number;
  /** The ascension's goal: a target TE, or (an end-time override) the unix second it ends at. */
  targetTE?: number;
  targetEndTime?: number;
  /** Skip Tier-13 attempts (AAP's `TIER_13_MIN_STARTING_TE` rule). */
  skipTier13: boolean;
  id: string;
}

/**
 * The best build of one route, or null when no build variant survives (under an end time, also when
 * none finishes its build phase by then: that wait can't be cut short). `pause` is awaited between
 * the expensive steps so the page stays responsive; `cancelled` stops early (null is returned).
 */
export async function runAlternativeRoute(
  inputs: RouteInputs,
  options: ShiftSavingOptions,
  pause: () => Promise<void>,
  cancelled: () => boolean
): Promise<AlternativeResult | null> {
  const context: SimulationContext = { ...inputs.context, shiftSaving: options };
  const pre = runUntilShift(inputs.startState, context, 'C3');
  const preC3 = { actions: pre.actions, state: pre.state, elapsedSeconds: pre.elapsedSeconds };
  await pause();
  if (cancelled()) return null;
  const { targetTE, targetEndTime } = inputs;
  const variants = runC3Variants(pre.state, context, 3, inputs.skipTier13).filter(
    v => !v.impossible && (targetEndTime === undefined || v.buildPhaseEnd <= targetEndTime)
  );
  const better = (a: AscensionSummary, b: AscensionSummary) =>
    targetEndTime === undefined ? a.totalDurationSeconds < b.totalDurationSeconds : compareProgress(a, b) > 0;
  let best: AlternativeResult | null = null;
  for (const v of variants) {
    await pause();
    if (cancelled()) return null;
    const r = runAscensionFromC3Variant(inputs.startState, preC3, v, context, inputs.startTime, inputs.id, targetTE, targetEndTime);
    if (!best || better(r.summary, best.summary)) {
      best = { ...r, variantKey: c3VariantKey(v) };
    }
  }
  return best;
}
