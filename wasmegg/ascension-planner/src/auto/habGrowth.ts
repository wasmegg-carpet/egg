/**
 * Hab growth in the auto planner.
 *
 * Every shift empties the habs, and they refill at the internal hatchery rate. From about 100 TE that
 * takes minutes, so the simulator normally treats habs as always full. Below that it takes hours (about
 * 18 at 50 TE), and full habs promise money and eggs the player never gets.
 *
 * With `context.habGrowth` set, population starts at 1 on each shift and grows, and every wait, purchase
 * and TE target is worked out from it. Without it, everything here is the full-habs arithmetic, to the bit.
 */
import { computeSnapshot } from 'lib/planners/engine/compute';
import { calculateEarningsForTime, integrateRate, solveForTime } from '../engine/apply';
import type { CalculationsSnapshot } from '@/types';
import type { EngineState, SimulationContext } from './types';

/** Ascensions starting below this TE simulate hab growth. At 100 TE habs fill in about 9 minutes. */
export const HAB_GROWTH_BELOW_TE = 100;

/** `context.habGrowth` for an ascension whose claimed TE is `te`, or undefined where habs count as full. */
export function habGrowthFor(te: number): SimulationContext['habGrowth'] {
  return te < HAB_GROWTH_BELOW_TE ? { te } : undefined;
}

/**
 * The farm's snapshot, as every auto planner shift reads it: at its real population with
 * `context.habGrowth`, else with full habs. TE only counts once claimed by a prestige, so with growth
 * the rates use the ascension's starting TE, whatever `state.te` has counted since.
 */
export function autoSnapshot(state: EngineState, context: SimulationContext): CalculationsSnapshot {
  if (!context.habGrowth) return computeSnapshot(state, context, { skipGrowth: true });
  const snapshot = computeSnapshot({ ...state, te: context.habGrowth.te }, context, { skipEpochConversion: true });
  return { ...snapshot, te: state.te };
}

/** The farm once its habs are full: for judging what a purchase is worth, not when it's affordable. */
export function fullHabsSnapshot(state: EngineState, context: SimulationContext): CalculationsSnapshot {
  return computeSnapshot(state, context, { skipGrowth: true });
}

/** Money earned over `seconds` from `snapshot` (no sale or boost boundary inside them). */
export function earnedOver(snapshot: CalculationsSnapshot, seconds: number, context: SimulationContext): number {
  return context.habGrowth ? calculateEarningsForTime(seconds, snapshot) : snapshot.offlineEarnings * seconds;
}

/** `state`'s population after `seconds` from `snapshot`. Unchanged when habs count as full. */
export function populationAfter(
  state: EngineState,
  snapshot: CalculationsSnapshot,
  seconds: number,
  context: SimulationContext
): number {
  if (!context.habGrowth) return state.population;
  const grown = snapshot.population + (snapshot.offlineIHR / 60) * seconds;
  return Math.max(snapshot.population, Math.min(snapshot.habCapacity, grown));
}

/** How a farm's delivery rate climbs to its peak while its habs fill. */
export interface DeliveryRamp {
  population: number;
  chickensPerSecond: number;
  eggsPerChickenPerSecond: number;
  habCapacity: number;
}

/**
 * The ramp of a TE wait on the farm in `state`: from its own population, or from the single chicken a
 * shift leaves (`afterShift`). Undefined when habs count as full.
 */
export function rampFor(state: EngineState, context: SimulationContext, afterShift = false): DeliveryRamp | undefined {
  if (!context.habGrowth) return undefined;
  const snapshot = autoSnapshot(state, context);
  return {
    population: afterShift ? 1 : snapshot.population,
    chickensPerSecond: snapshot.offlineIHR / 60,
    eggsPerChickenPerSecond: snapshot.ratePerChickenPerSecond,
    habCapacity: snapshot.habCapacity,
  };
}

/** Eggs delivered in `seconds` at `peakELR`, climbing to it along `ramp` when there is one. */
export function eggsOver(seconds: number, peakELR: number, ramp?: DeliveryRamp): number {
  if (!ramp) return peakELR * seconds;
  return integrateRate(
    seconds,
    ramp.population,
    ramp.chickensPerSecond,
    ramp.eggsPerChickenPerSecond,
    peakELR,
    ramp.habCapacity
  );
}

/** Seconds to deliver `eggs`: the inverse of `eggsOver`. */
export function secondsForEggs(eggs: number, peakELR: number, ramp?: DeliveryRamp): number {
  if (!ramp) return eggs / peakELR;
  return solveForTime(
    eggs,
    ramp.population,
    ramp.chickensPerSecond,
    ramp.eggsPerChickenPerSecond,
    peakELR,
    ramp.habCapacity
  );
}
