/**
 * The simulator's side of the player's availability schedule (lib/availability/PLAN.md §5).
 *
 * Two mechanisms, both no-ops without `context.availability`:
 *
 * - Holds. Before a player action lands in time the schedule blocks for it, time advances to the next
 *   moment it allows, as a `wait_for_time` marked with `payload.availability` (`AvailabilityHold`).
 *   Build-phase holds use `advanceTimeWithBoundaries` (bank and eggs accrue, sale/boost toggles are
 *   stepped); TE-phase holds credit TE on the egg the farm is on, the way `wait_for_te` does.
 * - Wall budgets. A shift's time limit (C1's 30 minutes, ...) counts available time only. It is turned
 *   into the wall-clock span those available seconds cover from the shift's start, once, so every
 *   existing `elapsed + wait > limit` check keeps working unchanged.
 */
import type { Action } from '@/types/actions/meta';
import { createSimAction } from '@/types/actions/meta';
import type { VirtueEgg } from '@/types';
import type { AvailabilityHold } from 'lib/planners/types/actions/wait';
import { autoSnapshot, earnedOver, populationAfter, rampFor } from '@/auto/habGrowth';
import { getTimeToSave } from '../../../engine/apply';
import { applyAction } from '../../../engine/apply';
import { advanceAllowed, blockReasonAt, nextAllowedAt, type Level } from '@/lib/availability/schedule';
import { computeTEEarned } from '../../te-thresholds';
import type { AscensionSummary, EngineState, ShiftResult, SimulationContext } from '../../types';
import { countTEThresholdsPassed, getThresholdForTE } from '@/lib/truthEggs';
import { solveTEDistributionForDeadline } from '../te-wait';
import { advanceTimeWithBoundaries, type AdvanceTimeResult } from './advanceTime';
import { applyShiftIfNeeded } from './actionHelpers';

type Held = AvailabilityHold['held'];

/** The unix second `state` is at (`lastStepTime` is seconds into the plan). */
export function absTimeOf(state: EngineState, context: SimulationContext): number {
  return context.ascensionStartTime + ((state.lastStepTime || 0) - context.planStartOffset);
}

/**
 * Seconds from `abs` until an action that first waits `wait` seconds can land: `wait` itself, or more
 * when it would land in time blocked for `need`. Exactly `wait` without a schedule (no float residue).
 */
export function landingDelay(context: SimulationContext, abs: number, wait: number, need: Level = 'all'): number {
  const c = context.availability;
  if (!c) return wait;
  const at = nextAllowedAt(c, abs + wait, need);
  return at > abs + wait ? at - abs : wait;
}

/** `seconds` of available time from `abs`, as wall-clock seconds. Unchanged without a schedule. */
export function wallBudgetAt(context: SimulationContext, abs: number, seconds: number, need: Level = 'all'): number {
  const c = context.availability;
  if (!c || !Number.isFinite(seconds)) return seconds;
  return advanceAllowed(c, abs, seconds, need) - abs;
}

/** `wallBudgetAt` from `state`'s own moment. */
export function wallBudget(state: EngineState, context: SimulationContext, seconds: number, need: Level = 'all'): number {
  return context.availability ? wallBudgetAt(context, absTimeOf(state, context), seconds, need) : seconds;
}

function holdOf(context: SimulationContext, abs: number, need: 'all' | 'shift', held: Held): AvailabilityHold {
  const reason = blockReasonAt(context.availability, abs, need);
  const to = nextAllowedAt(context.availability, abs, need);
  return { need, held, from: reason?.span[0] ?? abs, to, ...(reason?.date ? { date: reason.date } : {}) };
}

/** Marks every wait pushed since `fromIndex` as this hold. A hold that crosses a sale or boost boundary
 *  is several waits; `countAvailabilityHolds` counts it once. */
function markHold(actions: Action[], fromIndex: number, hold: AvailabilityHold): void {
  for (let i = fromIndex; i < actions.length; i++) {
    const a = actions[i];
    if (a.type.startsWith('wait_for_')) (a.payload as { availability?: AvailabilityHold }).availability = hold;
  }
}

/**
 * Build phase: hold until `need` is allowed, advancing with `advanceTimeWithBoundaries` from
 * `currentState`, which is `elapsedSeconds` into the caller's own clock. `heldSeconds` 0: nothing held.
 * Afterwards the moment is allowed for `need` (spans never touch, so one step out is enough).
 */
export function holdBuildPhase(
  currentState: EngineState,
  actions: Action[],
  elapsedSeconds: number,
  context: SimulationContext,
  held: Held,
  need: 'all' | 'shift' = 'all',
  /** The caller's own clock, when it keeps one (`baseAbsTime + elapsedSeconds`); else from the state. */
  absNow?: number
): AdvanceTimeResult & { heldSeconds: number } {
  const c = context.availability;
  if (!c) return { currentState, elapsedSeconds, heldSeconds: 0 };
  const abs = absNow ?? absTimeOf(currentState, context);
  const to = nextAllowedAt(c, abs, need);
  if (!(to > abs)) return { currentState, elapsedSeconds, heldSeconds: 0 };
  const hold = holdOf(context, abs, need, held);
  const from = actions.length;
  const result = advanceTimeWithBoundaries(currentState, actions, elapsedSeconds, context, abs - elapsedSeconds, to - abs);
  markHold(actions, from, hold);
  return { ...result, heldSeconds: to - abs };
}

/**
 * Build phase, before a shift: hold for 'all', then shift (if not already on `toEgg`). The hold's
 * seconds come back as `elapsedSeconds`, for the shift to add to its own.
 */
export function holdThenShiftIfNeeded(
  state: EngineState,
  context: SimulationContext,
  toEgg: VirtueEgg
): { state: EngineState; actions: Action[]; elapsedSeconds: number } {
  const actions: Action[] = [];
  const held = holdBuildPhase(state, actions, 0, context, 'shift');
  const shifted = applyShiftIfNeeded(held.currentState, context, toEgg);
  return { state: shifted.state, actions: [...actions, ...shifted.actions], elapsedSeconds: held.elapsedSeconds };
}

/**
 * TE phase: hold until `need` is allowed (default 'shift', for the next TE-earning shift) while the farm
 * lays on the egg it is on at `peakELR`, crediting TE there the way `wait_for_te` does. At most
 * `maxSeconds` (deadline mode). Returns an empty result when nothing is held.
 */
export function holdTEPhase(
  state: EngineState,
  context: SimulationContext,
  peakELR: number,
  maxSeconds = Infinity,
  need: 'all' | 'shift' = 'shift',
  held: Held = 'shift'
): ShiftResult {
  const none: ShiftResult = { actions: [], elapsedSeconds: 0, endState: state };
  const c = context.availability;
  if (!c) return none;
  const abs = absTimeOf(state, context);
  const to = nextAllowedAt(c, abs, need);
  const seconds = Math.min(to - abs, maxSeconds);
  if (!(seconds > 0)) return none;

  const egg = state.currentEgg;
  const startEggs = state.eggsDelivered[egg] || 0;
  const te = peakELR > 0 ? computeTEEarned(startEggs, peakELR, seconds, rampFor(state, context)) : { teEarned: 0, finalEggsDelivered: startEggs };

  const action = createSimAction('wait_for_time', { totalTimeSeconds: seconds, availability: holdOf(context, abs, need, held) });
  let next = applyAction({ ...state }, action);
  const snap = autoSnapshot(next, context);
  const earned = earnedOver(snap, seconds, context);
  next = {
    ...next,
    population: populationAfter(next, snap, seconds, context),
    lastStepTime: (next.lastStepTime || 0) + seconds,
    bankValue: (next.bankValue || 0) + earned,
    eggsDelivered: { ...next.eggsDelivered, [egg]: te.finalEggsDelivered },
    teEarned: { ...next.teEarned, [egg]: (next.teEarned[egg] || 0) + te.teEarned },
    te: (next.te || 0) + te.teEarned,
  };
  action.endState = autoSnapshot(next, context);
  action.totalTimeSeconds = seconds;
  action.bankDelta = earned;
  return { actions: [action], elapsedSeconds: seconds, endState: next };
}

/**
 * The wait before a planned purchase. The plan's own wait when nothing has been held yet (so plans
 * without a schedule are untouched); after a hold, the bank is ahead of the plan's, so the wait is
 * worked out again from the real bank and earnings. With hab growth it always is.
 */
export function plannedWait(state: EngineState, context: SimulationContext, cost: number, planWait: number, anyHeld: boolean): number {
  if (!anyHeld && !context.habGrowth) return planWait;
  const snap = autoSnapshot(state, context);
  if (context.habGrowth) return getTimeToSave(cost, snap);
  const short = cost - (state.bankValue || 0);
  if (short <= 0) return 0;
  return snap.offlineEarnings > 0 ? short / snap.offlineEarnings : planWait;
}

const ALL_VIRTUE_EGGS: VirtueEgg[] = ['curiosity', 'integrity', 'resilience', 'humility', 'kindness'];

/**
 * The next prestige after an ascension that ends at `summary.endTime` (PLAN.md §5.6). A prestige
 * starts a build, so it waits for an 'all' moment; meanwhile the farm keeps laying on the egg it ended
 * on at the ascension's peak rate, and those eggs (and any TE they pass) carry into the next start.
 * Returns the moment to start the next ascension and the summary to chain from (`deriveNextStartState`),
 * which is `summary` itself when nothing is held.
 */
export function holdNextPrestige(
  summary: AscensionSummary,
  actions: readonly Action[],
  context: Pick<SimulationContext, 'availability'>
): { startTime: number; chainFrom: AscensionSummary; heldSeconds: number } {
  const c = context.availability;
  const end = summary.endTime;
  const startTime = c ? nextAllowedAt(c, end, 'all') : end;
  if (!(startTime > end)) return { startTime: end, chainFrom: summary, heldSeconds: 0 };
  const heldSeconds = startTime - end;
  let egg: VirtueEgg | undefined;
  for (let i = actions.length - 1; i >= 0 && !egg; i--) {
    const a = actions[i];
    if (a.type === 'shift') egg = a.payload.toEgg;
  }
  if (!egg || !(summary.maxELR > 0)) return { startTime, chainFrom: summary, heldSeconds };
  // The hold is known ahead, so the TE phase is planned to end at the prestige: the held time goes to the
  // cheapest next TEs across the eggs, the rest part-way on the next in line, as an end-time override does and
  // as Chain Finder spreads a wait (lib/availability/SPLIT.md §6, Q1).
  const current = Object.fromEntries(ALL_VIRTUE_EGGS.map(e => [e, countTEThresholdsPassed(summary.eggsDelivered[e] || 0)])) as Record<VirtueEgg, number>;
  const dist = solveTEDistributionForDeadline(current, summary.eggsDelivered, summary.maxELR, heldSeconds);
  const eggsDelivered = { ...summary.eggsDelivered };
  const finalTE = { ...summary.finalTE };
  for (const e of ALL_VIRTUE_EGGS) {
    if (dist.targets[e] > current[e]) eggsDelivered[e] = Math.max(eggsDelivered[e] || 0, getThresholdForTE(dist.targets[e]));
    finalTE[e] = Math.max(finalTE[e] || 0, countTEThresholdsPassed(eggsDelivered[e] || 0));
  }
  if (dist.partial) eggsDelivered[dist.partial.egg] = Math.max(eggsDelivered[dist.partial.egg] || 0, dist.partial.eggsDelivered);
  else if (!ALL_VIRTUE_EGGS.some(e => dist.targets[e] > current[e])) {
    // Every egg at its cap: the eggs still land on the farm's egg, though they make no TE.
    eggsDelivered[egg] = computeTEEarned(summary.eggsDelivered[egg] || 0, summary.maxELR, heldSeconds).finalEggsDelivered;
  }
  return { startTime, chainFrom: { ...summary, eggsDelivered, finalTE }, heldSeconds };
}

/** When a first ascension asked to start at `start` can: the next 'all' moment. */
export function prestigeStartAt(context: Pick<SimulationContext, 'availability'>, start: number): number {
  return context.availability ? nextAllowedAt(context.availability, start, 'all') : start;
}
