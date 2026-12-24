/**
 * One cell of the precomputed build table: what a fresh ascension's expensive build leaves behind,
 * kept as a few numbers per C3 variant, and the arithmetic that turns those numbers into the time
 * to any target TE.
 *
 * The cell format, start state and reference week match AutoAutoAP's instant-answer table
 * (github.com/william-egginc/AutoAutoAP, branch ascension-chain-search: src/search/precomputedLeg.ts
 * and src/search/tableBuild.ts), so a directory written by scripts/buildTable.ts packs with their
 * `precompute.ts --pack` unchanged.
 *
 * THE SPLIT. A fresh ascension is a build (C1..R1, a C3 sale variant, H1, then K3's vehicle
 * purchases), then waiting at the build's peak delivery rate: K3 on kindness until the later of the
 * sale ending and kindness's share of the goal, then C4/I2/R2/H2 each until its share, re-sharing
 * the goal before each wait among the eggs not yet visited (`runAscension`). Nothing after the build
 * depends on the calendar, so `tailTo` replays it with the simulator's own helpers.
 *
 * Pinia-free: runs in Node (scripts/buildTable.ts) and in vitest.
 */
import { deriveNextStartState, runUntilShift } from '@/auto/ascension';
import { runC3Variants, type C3Variant } from '@/auto/shifts/c3';
import { runH1 } from '@/auto/shifts/h1';
import { distributeTargetTE } from '@/auto/shifts/te-wait';
import { computeTEEarned, timeToEarnTE } from '@/auto/te-thresholds';
import { habGrowthFor, rampFor, type DeliveryRamp } from '@/auto/habGrowth';
import { holdThenShiftIfNeeded } from '@/auto/shifts/helpers/availability';
import { nextAllowedAt, type CompiledAvailability } from '@/lib/availability/schedule';
import { runMaxVehiclesPlan } from '@/auto/shifts/helpers/vehicles';
import { computeRealisticELR } from 'lib/planners/calculations/realisticELR';
import { calculateArtifactModifiers } from '@/lib/artifacts';
import { getLocalTimestampInTimezone, PACIFIC_TIMEZONE } from 'lib/planners/events';
import { countTEThresholdsPassed, TE_BREAKPOINTS } from '@/lib/truthEggs';
import type { AscensionSummary, EngineState, SimulationContext } from '@/auto/types';
import type { VirtueEgg } from '@/types';

/** Matches `TIER_13_MIN_STARTING_TE` in useAscensionGenerator.ts (not exported there). */
export const TIER_13_MIN_STARTING_TE = 190;

/** Hours in a week: the table's second key. Hour 0 = Monday 00:00 Pacific. */
export const WEEK_HOURS = 168;

/**
 * The week every cell is simulated in: Monday 11 January 2027, 00:00 Pacific — AutoAutoAP's
 * `REFERENCE_WEEK`. Clear of daylight saving changes for the three weeks a 3-sale build can take
 * from its last hour.
 */
export const REFERENCE_WEEK = getLocalTimestampInTimezone('2027-01-11', '00:00', PACIFIC_TIMEZONE);

/** The five eggs in table order; also the order `delivered` is stored in. */
export const EGG_ORDER: VirtueEgg[] = ['curiosity', 'kindness', 'integrity', 'resilience', 'humility'];
/** The waits after the build, in `allShifts` order (K3, C4, I2, R2, H2). */
const WAIT_ORDER: VirtueEgg[] = ['kindness', 'curiosity', 'integrity', 'resilience', 'humility'];
/** When H1 does the build wait (`BuildParams.humilityFirst`): K3 becomes a plain TE wait, H2 drops out. */
const HUMILITY_FIRST_ORDER: VirtueEgg[] = ['humility', 'kindness', 'curiosity', 'integrity', 'resilience'];

/** One C3 variant's build, as the tail needs it. Times are seconds from the ascension's start. */
export interface BuildParams {
  /** Sales the build waits through (1-3); 0 for the buy-now build (`buyNow`). */
  sales: number;
  /** The buy-now build (C3Params.buyNow): the rest bought at full price, done before any Research
   * Sale, so `saleEnd` is when C3 ended. Flag 32 in table.bin. */
  buyNow?: boolean;
  /** Whether the build also reaches for the tier-13 unlock. */
  tier13: boolean;
  /** When K3's wait begins: the build and K3's purchases done. */
  waitStart: number;
  /** When the build phase ends (`buildPhaseEnd`): C3's last purchase, which may be before its last
   *  sale ends. K3 waits at least this long. */
  saleEnd: number;
  /** The peak delivery rate every wait runs at, eggs per second. */
  peakELR: number;
  /** Eggs delivered on each egg when K3's wait begins, in `EGG_ORDER`. */
  delivered: number[];
  /**
   * H1 does the build wait on Humility (C3 left nothing for K3 to buy; see `runAscension`), so the
   * waits run Humility, Kindness, Curiosity, Integrity, Resilience. Only recorded on tables built for
   * an availability schedule, and on builds with `fillSeconds`: otherwise the order doesn't change
   * the tail (`tailTo`).
   */
  humilityFirst?: boolean;
  /**
   * Start TEs below 100 only (auto/habGrowth.ts): seconds for empty habs to fill to `peakELR`. Every
   * egg shifted to after the build starts from empty. Absent: habs count as always full.
   */
  fillSeconds?: number;
  /** With `fillSeconds`: how many of them had passed when the build wait began. */
  filledSeconds?: number;
  /** The egg (`EGG_ORDER` index) the farm in progress is on, for Chain Finder's Continue with
   *  `fillSeconds`: its habs are part-filled already. Never in a table. */
  firstEgg?: number;
}

/** The C1..R1 run every C3 variant of a cell starts from. */
export interface Prefix {
  state: EngineState;
  elapsedSeconds: number;
}

/**
 * Eggs delivered per egg (EGG_ORDER) at TE `te`, shared the way the simulator shares a goal
 * (cheapest next TE first, from nothing), each egg exactly on its threshold.
 */
export function canonicalDelivered(te: number): number[] {
  const zero = Object.fromEntries(EGG_ORDER.map(e => [e, 0])) as Record<VirtueEgg, number>;
  const perEgg = distributeTargetTE(zero, te);
  return EGG_ORDER.map(e => (perEgg[e] > 0 ? TE_BREAKPOINTS[perEgg[e] - 1] : 0));
}

/**
 * The state a fresh ascension starts from at TE `te`, as if the last one had just ended there:
 * `base`'s permanent progress, a reset farm, and the canonical egg counts.
 */
export function startStateAt(base: EngineState, te: number): EngineState {
  const delivered = canonicalDelivered(te);
  return deriveNextStartState(
    {
      finalTE: Object.fromEntries(EGG_ORDER.map((e, i) => [e, countTEThresholdsPassed(delivered[i])])),
      endSoulEggs: base.soulEggs,
      endShiftCount: base.shiftCount,
      eggsDelivered: Object.fromEntries(EGG_ORDER.map((e, i) => [e, delivered[i]])),
    } as unknown as AscensionSummary,
    base
  );
}

/** `context` with this cell's start time and, given its start TE, hab growth: the way
 *  useAscensionGenerator.ts sets them per ascension. */
export function contextAt(context: SimulationContext, start: number, te?: number): SimulationContext {
  const at = { ...context, ascensionStartTime: start, planStartOffset: 0 };
  return te === undefined ? at : { ...at, habGrowth: habGrowthFor(te) };
}

/** The C1..R1 run, exactly as useAscensionGenerator.ts precomputes it for every variant. */
export function prefixAt(state: EngineState, context: SimulationContext): Prefix {
  const pre = runUntilShift(state, context, 'C3');
  return { state: pre.state, elapsedSeconds: pre.elapsedSeconds };
}

/** Every C3 variant still possible from `prefix`, with `context`'s start time. */
export function variantsFrom(prefix: Prefix, context: SimulationContext, te: number): C3Variant[] {
  return runC3Variants(prefix.state, context, 3, te < TIER_13_MIN_STARTING_TE).filter(v => !v.impossible);
}

/**
 * H1 and K3's purchases replayed exactly as `runAscension` runs them when it resumes a C3 variant
 * at H1, stopping where K3's wait would begin: the state that wait begins in, and when.
 */
export function k3StateOf(
  prefix: Prefix,
  v: C3Variant,
  context: SimulationContext
): { k3: EngineState; waitStart: number; humilityFirst: boolean } {
  let state = JSON.parse(JSON.stringify(v.result.endState)) as EngineState;
  let elapsed = prefix.elapsedSeconds + v.result.elapsedSeconds;
  state.lastStepTime = elapsed;
  // A shift-saving build path without H1 (scripts/rotationExperiment.ts) keeps C1's set on.
  const h1 = context.shiftSaving?.skipH1
    ? { actions: [], elapsedSeconds: 0, endState: state }
    : runH1(state, context);
  state = h1.endState;
  elapsed += h1.elapsedSeconds;
  state.lastStepTime = elapsed;
  // `runAscension`'s test for H1 taking over K3's wait: H1 shifted, and there are no vehicles to buy.
  const humilityFirst =
    h1.actions.some(a => a.type === 'shift') &&
    !runMaxVehiclesPlan(state, context, Infinity).actions.some(a => a.type === 'buy_vehicle' || a.type === 'buy_train_car');
  // As runK3 does it: held for the player's schedule first (a no-op without one).
  const shifted = holdThenShiftIfNeeded(state, context, 'kindness');
  const vehicles = runMaxVehiclesPlan(shifted.state, context, Infinity);
  return { k3: vehicles.endState, waitStart: elapsed + shifted.elapsedSeconds + vehicles.elapsedSeconds, humilityFirst };
}

export function paramsOf(prefix: Prefix, v: C3Variant, context: SimulationContext): BuildParams {
  const { k3, waitStart, humilityFirst } = k3StateOf(prefix, v, context);
  const peakELR = computeRealisticELR(
    k3.researchLevels,
    calculateArtifactModifiers(k3.artifactLoadout),
    context.epicResearchLevels,
    context.colleggtibleModifiers
  ).effectiveRate;
  const ramp = rampFor(k3, context);
  return {
    sales: v.saleCount,
    tier13: !!v.attemptTier13Unlock,
    waitStart,
    saleEnd: v.buildPhaseEnd - context.ascensionStartTime,
    peakELR,
    delivered: EGG_ORDER.map(e => k3.eggsDelivered[e] || 0),
    ...((context.availability || ramp) && humilityFirst ? { humilityFirst: true } : {}),
    // Last, as unpackTable reads it back (checkPacked compares JSON).
    ...(v.saleCount === 0 ? { buyNow: true } : {}),
    ...(ramp ? fillOf(ramp, peakELR) : {}),
  };
}

/** A ramp as a build records it: in seconds of hatching from empty habs. */
export function fillOf(ramp: DeliveryRamp, peakELR: number): { fillSeconds: number; filledSeconds: number } {
  const full = Math.min(ramp.habCapacity, peakELR / ramp.eggsPerChickenPerSecond);
  return {
    fillSeconds: full / ramp.chickensPerSecond,
    filledSeconds: Math.min(ramp.population, full) / ramp.chickensPerSecond,
  };
}

/** A cell's builds from a C1..R1 prefix (fresh or reused) at `context`'s start time. */
export function buildsFrom(prefix: Prefix, context: SimulationContext, te: number): BuildParams[] {
  return variantsFrom(prefix, context, te).map(v => paramsOf(prefix, v, context));
}

export interface Tail {
  /** Seconds from the ascension's start to its end. */
  seconds: number;
  /** TE when it ends. Usually the target; more when K3's wait for the sale overshoots it. */
  endTE: number;
  /** Eggs delivered per egg when it ends, in `EGG_ORDER`. */
  delivered: number[];
}

/**
 * The time from the ascension's start to `target` total TE with this build (`runAscension`'s K3..H2
 * for a whole-TE goal), or null when the eggs cannot carry that much TE.
 */
export function tailTo(
  p: BuildParams,
  target: number,
  /** With a schedule (a table built for one): the ascension's start (unix seconds) and the schedule.
   *  Each TE-phase shift then waits for a 'shift' moment, the farm laying on the egg it is on, exactly
   *  as `runAscension`'s `runTEEarningShift` holds. */
  schedule?: { start: number; availability: CompiledAvailability }
): Tail | null {
  const delivered = Object.fromEntries(EGG_ORDER.map((e, i) => [e, p.delivered[i]])) as Record<VirtueEgg, number>;
  const locked: VirtueEgg[] = [];
  let t = p.waitStart;
  const order = p.humilityFirst ? HUMILITY_FIRST_ORDER : WAIT_ORDER;
  // The build wait's egg (K3's Kindness, or H1's Humility) is the one the farm is on.
  const first = order[0];
  let current: VirtueEgg = first;
  // With `fillSeconds`, the farm's place on the ramp, its population counted in seconds of hatching.
  const fill = p.fillSeconds;
  let filled = p.filledSeconds ?? 0;
  const ramp = (): DeliveryRamp | undefined =>
    fill
      ? { population: filled, chickensPerSecond: 1, eggsPerChickenPerSecond: p.peakELR / fill, habCapacity: fill }
      : undefined;
  for (const egg of order) {
    let targets = distributeTargetTE(delivered, target, locked);
    let have = countTEThresholdsPassed(delivered[egg] || 0);
    let need = Math.max(0, targets[egg] - have);
    if (schedule && egg !== current && need > 0) {
      const at = schedule.start + t;
      const held = nextAllowedAt(schedule.availability, at, 'shift') - at;
      if (held > 0) {
        delivered[current] = computeTEEarned(delivered[current] || 0, p.peakELR, held, ramp()).finalEggsDelivered;
        t += held;
        filled += held;
        targets = distributeTargetTE(delivered, target, locked);
        have = countTEThresholdsPassed(delivered[egg] || 0);
        need = Math.max(0, targets[egg] - have);
      }
    }
    // A shift empties the habs.
    if (egg !== current && need > 0) filled = 0;
    // K3 waits for the sale to end whatever the goal; the others only for their share.
    let wait = egg === first ? Math.max(0, p.saleEnd - t) : 0;
    if (need > 0) {
      const teWait = timeToEarnTE(delivered[egg] || 0, p.peakELR, need, ramp());
      if (!Number.isFinite(teWait)) return null;
      wait = Math.max(wait, teWait);
    }
    if (wait > 0) {
      delivered[egg] = computeTEEarned(delivered[egg] || 0, p.peakELR, wait, ramp()).finalEggsDelivered;
      t += wait;
      filled += wait;
    }
    if (need > 0 || egg === first) current = egg;
    locked.push(egg);
  }
  const endTE = EGG_ORDER.reduce((n, e) => n + countTEThresholdsPassed(delivered[e] || 0), 0);
  return endTE >= target ? { seconds: t, endTE, delivered: EGG_ORDER.map(e => delivered[e] || 0) } : null;
}
