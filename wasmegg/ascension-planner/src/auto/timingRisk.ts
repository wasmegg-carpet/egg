/**
 * Timing risk of one AAP build: what running late does to its final delivery rate and finish time.
 *
 * Players never keep up with a plan exactly, so this reruns the build with things going wrong:
 *
 * - **Missed purchases**: everything in a sale's last 1, 3 or 8 hours. After an earlier
 *   sale the rest of C3 is planned again from the sale's end (the bank kept filling), so the numbers
 *   assume the player replans. After the final sale the build stops at what was bought.
 * - **Cushion**: how many hours of saving short the player can reach the final sale and still end on the
 *   plan's delivery rate.
 * - **Other starts**: the same build for the same final sale, started some hours earlier or later.
 *
 * Every rerun is a real simulation (seconds in all, longer on slow accounts), so it only runs when asked,
 * in workers/timingRisk.worker.ts. Pinia-free for that reason. Slack alone is `saleSlack.ts`.
 */
import { runAscensionFromC3Variant, runUntilShift } from '@/auto/ascension';
import { runC3, type C3Variant } from '@/auto/shifts/c3';
import { applyShiftAction } from '@/auto/shifts/helpers/actionHelpers';
import { advanceTimeWithBoundaries } from '@/auto/shifts/helpers/advanceTime';
import { nextAllowedAt } from '@/lib/availability/schedule';
import { autoSnapshot } from '@/auto/habGrowth';
import { applyAction } from '@/engine/apply';
import { getTiers, isTierUnlocked } from '@/calculations/commonResearch';
import { getBuildPhaseEndForSaleCount } from 'lib/planners/events';
import { saleSlacks, type SaleSlack, type TimedPurchase } from '@/auto/saleSlack';
import type { AscensionSummary, EngineState, ShiftResult, SimulationContext } from '@/auto/types';
import type { Action } from '@/types/actions/meta';

const HOUR = 3600;
/** The windows before a sale's end whose purchases are missed, in hours. */
export const MISSED_HOURS = [1, 3, 8] as const;
/** The other starts every analysis tries, in hours from the plan's (negative: earlier). */
export const START_OFFSETS = [-3, -1, 1, 3] as const;
/** The longest cushion looked for, in hours of saving. */
export const MAX_CUSHION_HOURS = 72;
/** Rate changes smaller than this fraction are the planner's own noise, not a loss. */
export const RATE_NOISE = 0.001;

/** How an ascension came out, as far as timing risk compares it. */
export type PlanResult = Pick<AscensionSummary, 'maxELR' | 'endTime' | 'endTE'>;

/** One build to analyze, as plain data (it is posted to a worker). */
export interface TimingRiskInput {
  /** The ascension's pre-C1 start state and context, as AAP simulated it. */
  startState: EngineState;
  context: SimulationContext;
  startTime: number;
  targetTE?: number;
  targetEndTime?: number;
  saleCount: number;
  tier13: boolean;
  /** The displayed plan's results: what every rerun is compared with. */
  plan: PlanResult;
}

/** A rerun against the plan. */
export interface Outcome {
  /** Final delivery rate change, as a fraction (-0.02: 2% lower). 0 within `RATE_NOISE`. */
  rateChange: number;
  /** Seconds the ascension ends later than planned (negative: sooner). 0 under an end-time override. */
  laterSeconds: number;
  /** TE fewer than planned by the end: only differs under an end-time override. */
  teFewer: number;
}

export interface MissedWindow {
  /** Hours before the sale's end. */
  hours: number;
  /** Research levels missed. */
  levels: number;
  /** The most expensive research missed. */
  topResearchId: string | null;
  /** The highest tier the missed purchases would have unlocked. */
  unlocksTier: number | null;
  /** Null when nothing is bought in the window, or the ascension can't end in time without it. */
  outcome: Outcome | null;
}

export interface SaleRisk {
  number: number;
  isFinal: boolean;
  slackSeconds: number | null;
  missed: MissedWindow[];
}

export interface OtherStart {
  /** Hours from the plan's start (negative: earlier). */
  offset: number;
  /** Null when the schedule blocks a prestige then, or the build can't be finished from there. */
  result: { outcome: Outcome; finalSlackSeconds: number | null } | null;
}

export interface TimingRisk {
  sales: SaleRisk[];
  /** Hours of saving short at the final sale that keep the plan's rate (`MAX_CUSHION_HOURS`: at least
   *  that). Null when C3 starts during its only sale, so there is no saving before it. */
  cushionHours: number | null;
  starts: OtherStart[];
}

/** One build of an ascension, up to the end of C3. */
interface Build {
  context: SimulationContext;
  startTime: number;
  /** C1 to R1. */
  prefix: { actions: Action[]; state: EngineState; elapsedSeconds: number };
  c3: ShiftResult;
}

const absOf = (state: EngineState, context: SimulationContext) =>
  context.ascensionStartTime + ((state.lastStepTime || 0) - context.planStartOffset);

const maxTier = () => Math.max(...getTiers());

/** C1 to C3 as AAP runs them, or null when the build can't reach the Tier 13 unlock it is for. */
function buildFrom(input: TimingRiskInput, startTime: number, buildPhaseEnd: number): Build | null {
  const context: SimulationContext = { ...input.context, ascensionStartTime: startTime, planStartOffset: 0 };
  const pre = runUntilShift(input.startState, context, 'C3');
  const prefix = { actions: pre.actions, state: pre.state, elapsedSeconds: pre.elapsedSeconds };
  const attemptTier13Unlock = input.tier13;
  const c3 = runC3(prefix.state, context, buildPhaseEnd, undefined, { attemptTier13Unlock });
  if (attemptTier13Unlock && !isTierUnlocked(c3.endState.researchLevels, maxTier())) return null;
  return { context, startTime, prefix, c3 };
}

/** The ascension finished from C3 ending in `endState`, or null when it can't end by an overridden time. */
function finish(
  input: TimingRiskInput,
  build: Build,
  endState: EngineState,
  actions: Action[] = []
): AscensionSummary | null {
  const { context, prefix, startTime } = build;
  const buildPhaseEnd = absOf(endState, context);
  if (input.targetEndTime !== undefined && buildPhaseEnd > input.targetEndTime) return null;
  const variant: C3Variant = {
    saleCount: input.saleCount,
    attemptTier13Unlock: input.tier13,
    buildPhaseEnd,
    impossible: false,
    result: {
      actions,
      elapsedSeconds: buildPhaseEnd - absOf(prefix.state, context),
      endState: JSON.parse(JSON.stringify(endState)),
    },
  };
  return runAscensionFromC3Variant(
    input.startState,
    prefix,
    variant,
    context,
    startTime,
    'timing_risk',
    input.targetTE,
    input.targetEndTime
  ).summary;
}

function compare(plan: PlanResult, other: AscensionSummary): Outcome {
  const change = other.maxELR / plan.maxELR - 1;
  return {
    rateChange: Math.abs(change) < RATE_NOISE ? 0 : change,
    laterSeconds: other.endTime - plan.endTime,
    teFewer: plan.endTE - other.endTE,
  };
}

/**
 * The state at unix time `until` after making C3's purchases (`actions`, from `state`) that land before
 * `cutoff`. Time passes exactly as C3 passes it, so sales, boosts and their credits all apply.
 */
export function replayC3(
  state: EngineState,
  actions: readonly Action[],
  context: SimulationContext,
  cutoff: number,
  until?: number
): EngineState {
  const base = absOf(state, context);
  const log: Action[] = [];
  let current = state;
  let elapsed = 0;
  let at = base;
  const passTo = (time: number) => {
    const seconds = time - (base + elapsed);
    if (!(seconds > 0)) return;
    const r = advanceTimeWithBoundaries(current, log, elapsed, context, base, seconds);
    current = r.currentState;
    elapsed = r.elapsedSeconds;
  };
  for (const action of actions) {
    at += action.totalTimeSeconds || 0;
    if (action.type === 'shift') {
      passTo(at);
      const shifted = applyShiftAction(current, context, action.payload.toEgg);
      current = shifted.state;
      log.push(shifted.action);
    } else if (action.type === 'buy_research') {
      if (at >= cutoff) break;
      passTo(at);
      current = applyAction(current, action);
      log.push(action);
    }
  }
  if (until !== undefined) passTo(until);
  return current;
}

/** The rest of C3 planned again from `state`, the way AAP would pick: the build that ends soonest, or
 *  under an end-time override the one with the most TE. */
function replan(
  input: TimingRiskInput,
  build: Build,
  state: EngineState,
  buildPhaseEnd: number
): AscensionSummary | null {
  const missingTier13 = input.tier13 && !isTierUnlocked(state.researchLevels, maxTier());
  let best: AscensionSummary | null = null;
  for (const attemptTier13Unlock of missingTier13 ? [true, false] : [false]) {
    const c3 = runC3(state, build.context, buildPhaseEnd, undefined, { resume: true, attemptTier13Unlock });
    if (attemptTier13Unlock && !isTierUnlocked(c3.endState.researchLevels, maxTier())) continue;
    const summary = finish(input, build, c3.endState);
    if (!summary) continue;
    const better =
      !best || (input.targetEndTime !== undefined ? summary.endTE > best.endTE : summary.endTime < best.endTime);
    if (better) best = summary;
  }
  return best;
}

/** What missing a sale's purchases from `cutoff` on would do. */
function missedWindow(
  input: TimingRiskInput,
  build: Build,
  plan: AscensionSummary,
  sale: SaleSlack,
  buildPhaseEnd: number,
  hours: number
): MissedWindow {
  const cutoff = sale.end - hours * HOUR;
  const lost = sale.purchases.filter(p => p.at >= cutoff);
  if (lost.length === 0) return { hours, levels: 0, topResearchId: null, unlocksTier: null, outcome: null };
  const { state } = build.prefix;
  const actions = build.c3.actions;
  // The final sale has nothing after it: the build ends at the last purchase made.
  const after = replayC3(state, actions, build.context, cutoff, sale.isFinal ? undefined : sale.end);
  const summary = sale.isFinal ? finish(input, build, after) : replan(input, build, after, buildPhaseEnd);
  const top = lost.reduce((a: TimedPurchase, b) => (b.cost > a.cost ? b : a));
  const onPlan = { ...after.researchLevels };
  for (const p of lost) onPlan[p.researchId] = Math.max(onPlan[p.researchId] || 0, p.toLevel);
  const unlocked = getTiers().filter(t => isTierUnlocked(onPlan, t) && !isTierUnlocked(after.researchLevels, t));
  return {
    hours,
    levels: lost.length,
    topResearchId: top.researchId,
    unlocksTier: unlocked.length ? Math.max(...unlocked) : null,
    outcome: summary && compare(plan, summary),
  };
}

/** The most hours of saving short at the final sale's start that still end on the plan's rate. */
function cushion(
  input: TimingRiskInput,
  build: Build,
  plan: AscensionSummary,
  sale: SaleSlack,
  buildPhaseEnd: number
): number | null {
  const { context, prefix, c3 } = build;
  if (absOf(prefix.state, context) >= sale.start) return null;
  const atSale = replayC3(prefix.state, c3.actions, context, sale.start - 1, sale.start);
  const perHour = autoSnapshot(atSale, context).offlineEarnings * HOUR;
  const keepsRate = (hours: number) => {
    const summary = replan(
      input,
      build,
      { ...atSale, bankValue: (atSale.bankValue || 0) - hours * perHour },
      buildPhaseEnd
    );
    return !!summary && summary.maxELR >= plan.maxELR * (1 - RATE_NOISE);
  };
  if (keepsRate(MAX_CUSHION_HOURS)) return MAX_CUSHION_HOURS;
  let low = 0;
  let high = MAX_CUSHION_HOURS;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (keepsRate(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/**
 * The build started `offset` hours from the plan's start (negative: earlier), riding to the same final
 * sale. On its own so the player can ask for any start without a whole analysis.
 */
export function analyzeStart(input: TimingRiskInput, offset: number): OtherStart {
  const none: OtherStart = { offset, result: null };
  const start = input.startTime + offset * HOUR;
  const c = input.context.availability;
  if (c && nextAllowedAt(c, start, 'all') !== start) return none;
  const buildPhaseEnd = getBuildPhaseEndForSaleCount(input.startTime, input.saleCount);
  if (start >= buildPhaseEnd) return none;
  const build = buildFrom(input, start, buildPhaseEnd);
  // Too late a start leaves nothing of the final sale for C3.
  if (!build || absOf(build.prefix.state, build.context) >= buildPhaseEnd) return none;
  const summary = finish(input, build, build.c3.endState, build.c3.actions);
  if (!summary) return none;
  const slacks = saleSlacks(build.c3.actions, absOf(build.prefix.state, build.context));
  return {
    offset,
    result: { outcome: compare(input.plan, summary), finalSlackSeconds: slacks.at(-1)?.slackSeconds ?? null },
  };
}

/**
 * Analyzes one build. `onProgress` gets the steps done and the total after each simulation. Throws when
 * the rerun doesn't come out as the displayed plan (its inputs have changed since).
 */
export function analyzeTimingRisk(
  input: TimingRiskInput,
  onProgress: (done: number, total: number) => void = () => {}
): TimingRisk {
  const buildPhaseEnd = getBuildPhaseEndForSaleCount(input.startTime, input.saleCount);
  const build = buildFrom(input, input.startTime, buildPhaseEnd);
  const plan = build && finish(input, build, build.c3.endState, build.c3.actions);
  if (!build || !plan || Math.abs(plan.maxELR / input.plan.maxELR - 1) > 1e-6) {
    throw new Error('This plan no longer matches its inputs. Update the plan, then analyze it again.');
  }

  // C3's own purchases: C1 and C2 buy within minutes or hours of the start, long before a sale ends.
  const c3Start = absOf(build.prefix.state, build.context);
  const sales = saleSlacks(build.c3.actions, c3Start);
  const windows = (sale: SaleSlack) => MISSED_HOURS.filter(h => sale.end - h * HOUR > Math.max(c3Start, sale.start));
  const total = 2 + sales.reduce((n, s) => n + windows(s).length, 0) + START_OFFSETS.length;
  let done = 1;
  onProgress(done, total);
  const step = <T>(value: T): T => {
    onProgress(++done, total);
    return value;
  };

  const saleRisks = sales.map(sale => ({
    number: sale.number,
    isFinal: sale.isFinal,
    slackSeconds: sale.slackSeconds,
    missed: windows(sale).map(hours => step(missedWindow(input, build, plan, sale, buildPhaseEnd, hours))),
  }));
  const final = sales.at(-1);
  const cushionHours = step(final ? cushion(input, build, plan, final, final.end) : null);
  const starts = START_OFFSETS.map(offset => step(analyzeStart(input, offset)));
  return { sales: saleRisks, cushionHours, starts };
}
