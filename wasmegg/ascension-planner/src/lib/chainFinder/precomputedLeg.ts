/**
 * The arithmetic that turns a table build (src/buildTable/cell.ts `BuildParams`) into the time to
 * any target TE, ported from AutoAutoAP (github.com/william-egginc/AutoAutoAP, branch
 * ascension-chain-search, src/search/precomputedLeg.ts). Unlike cell.ts's `tailTo`, the tail here also
 * carries the end egg counts forward and can start late into the table's hour, which the route
 * search needs.
 *
 * Kept free of the simulator's shift code so the Chain Finder worker stays small: auto/shifts/
 * te-wait.ts pulls in the engine and the game data, so its `distributeTargetTE` is replaced by
 * `greedyOrder` (the same goal sharing, one TE at a time), and `tailTo` takes `sweepTails`' steps for
 * its one target. Both give the simulator's numbers to the bit; AutoAutoAP's `tailTo` and
 * `canonicalDelivered`, run alongside, agreed on every route tried.
 */
import { getTimezoneOffsetAt, PACIFIC_TIMEZONE } from 'lib/planners/events';
import { TE_BREAKPOINTS } from '@/lib/truthEggs';
import { rampEggs, rampSeconds, type FarmRamp } from '@/lib/habRamp';
import type { BuildParams } from '@/buildTable/cell';
import { blockedThrough, nextAllowedAt, type CompiledAvailability } from '@/lib/availability/schedule';
import { spanIndexAt } from '@/lib/availability/spans';
import type { VirtueEgg } from '@/types';

export type { BuildParams };

/** The five eggs in table order (cell.ts `EGG_ORDER`); also the order `delivered` is stored in. */
export const EGG_ORDER: VirtueEgg[] = ['curiosity', 'kindness', 'integrity', 'resilience', 'humility'];

/** The waits after the build, in `allShifts` order (K3, C4, I2, R2, H2). */
const WAIT_ORDER: VirtueEgg[] = ['kindness', 'curiosity', 'integrity', 'resilience', 'humility'];

/**
 * The egg a tail's farm is on when it ends (EGG_ORDER index), AutoAutoAP's `lastWaitEgg`: the last in
 * the waits' order whose count the waits raised, from the counts when K3's wait began to the end;
 * kindness (K3's own) when none was.
 */
export function lastWaitEgg(waitStart: number[], end: number[]): number {
  let egg: VirtueEgg = WAIT_ORDER[0];
  for (const e of WAIT_ORDER) {
    const i = EGG_ORDER.indexOf(e);
    if ((end[i] ?? 0) > (waitStart[i] ?? 0)) egg = e;
  }
  return EGG_ORDER.indexOf(egg);
}

/** Hours in a week: the table's second key. Hour 0 = Monday 00:00 Pacific. */
export const WEEK_HOURS = 168;

export interface Tail {
  /** Seconds from the ascension's start to its end. */
  seconds: number;
  /** TE when it ends. Usually the target; more when K3's wait for the sale overshoots it. */
  endTE: number;
  /** Eggs delivered on each egg when it ends (EGG_ORDER): where the next ascension starts from. */
  delivered: number[];
}

const canonicalCache = new Map<number, number[]>();
/**
 * Eggs delivered per egg (EGG_ORDER) at TE `te`, shared the way the simulator shares a goal, each egg
 * exactly on its threshold: every table build starts from this (cell.ts `canonicalDelivered`).
 */
export function canonicalDelivered(te: number): number[] {
  const hit = canonicalCache.get(te);
  if (hit) return hit;
  const perEgg = [0, 0, 0, 0, 0];
  for (const e of greedyOrder([0, 0, 0, 0, 0], GREEDY_IDX, te)) perEgg[e]++;
  const out = perEgg.map(n => (n > 0 ? TE_BREAKPOINTS[n - 1] : 0));
  canonicalCache.set(te, out);
  return out;
}

/**
 * A table build moved onto real egg counts at the same TE: the eggs the build itself delivers, added
 * to these. The build's own eggs come from earnings, not TE thresholds, so this is exact.
 */
export function rebase(b: BuildParams, te: number, delivered: number[]): BuildParams {
  const canon = canonicalDelivered(te);
  return { ...b, delivered: b.delivered.map((d, i) => delivered[i] + (d - canon[i])) };
}

/**
 * The time from the ascension's start to `target` total TE with this build, or null when the eggs
 * cannot carry that much TE. `lateBy`: seconds into the table's hour it really starts, which moves the
 * sale's end that much sooner.
 */
export function tailTo(p: BuildParams, target: number, lateBy = 0, sched?: TailSchedule): Tail | null {
  if (sched && sched.availability.weekOpen) {
    // Only the player's dates hold shifts: the plain tail, unless it reaches an Unavailable date (SPLIT.md §7).
    const plain = tailTo(p, target, lateBy);
    if (!plain || datesMiss(p, sched, plain.seconds)) return plain;
  }
  if (sched || p.fillSeconds) return scheduledTail(p, target, lateBy, sched);
  // `sweepTails` for the one target, without its arrays: the same steps in the same order, so the
  // same numbers to the bit (precomputedLeg.spec.ts). The route finder's hold pass prices many.
  const d = p.delivered;
  let now = 0;
  for (let e = 0; e < 5; e++) now += countTE(d[e] || 0);
  const m = Math.max(0, target - now);
  const all = greedyOrder(d, GREEDY_IDX, m);
  if (m > all.length) return null;
  let needK = 0;
  for (let i = 0; i < m; i++) if (all[i] === KIND) needK++;
  const rate = p.peakELR;
  const dk0 = d[KIND] || 0;
  let kWait = Math.max(0, p.saleEnd - lateBy - p.waitStart);
  if (needK > 0) {
    const tw = teWait(dk0, rate, needK);
    if (!Number.isFinite(tw)) return null;
    kWait = Math.max(kWait, tw);
  }
  const kEggs = kWait > 0 ? dk0 + rate * kWait : dk0;
  let t = p.waitStart;
  if (kWait > 0) t += kWait;
  let total = countTE(kEggs);
  const othersNow = now - countTE(dk0);
  const left = target - total - othersNow;
  if (left > m - needK) return null;
  const need = [0, 0, 0, 0, 0];
  for (let i = 0, k = 0; i < all.length && k < left; i++) {
    if (all[i] === KIND) continue;
    need[all[i]]++;
    k++;
  }
  const delivered = [0, 0, 0, 0, 0];
  delivered[KIND] = kEggs;
  for (const e of OTHERS_IDX) {
    const de = d[e] || 0;
    const tw = need[e] > 0 ? teWait(de, rate, need[e]) : 0;
    if (!Number.isFinite(tw)) return null;
    if (need[e] > 0 && tw > 0) t += tw;
    delivered[e] = need[e] > 0 && tw > 0 ? de + rate * tw : de;
    total += countTE(delivered[e]);
  }
  return total >= target ? { seconds: t, endTE: total, delivered } : null;
}

/**
 * The farm laying `seconds` more at `rate`, spread as a TE phase planned to end then would spread it
 * (lib/availability/SPLIT.md §6): cheapest next TE first, in `greedyOrder`'s order and ties (the order `tailTo`
 * and the Auto planner's `solveTEDistributionForDeadline` use), each egg to its next threshold while time lasts,
 * the rest part-way to the next one in line. Each egg's next TE costs more than its last, so going on from a
 * stop's counts is the same as planning the whole TE phase to end at the new time.
 *
 * `egg`: the egg the farm ends on (`fallbackEgg` when nothing could be laid: every egg at its cap). `lastTE`:
 * seconds into the wait the last whole TE was reached, or null when none was.
 */
export function spreadLaying(
  delivered: ArrayLike<number>,
  rate: number,
  seconds: number,
  fallbackEgg: number,
  /** The farm's habs still filling: an egg not visited yet then costs filling them too. */
  ramp?: FarmRamp
): { delivered: number[]; egg: number; lastTE: number | null } {
  const at = Array.from({ length: 5 }, (_, e) => delivered[e] || 0);
  if (!(rate > 0) || !(seconds > 0)) return { delivered: at, egg: fallbackEgg, lastTE: null };
  if (ramp) return spreadOnRamp(at, rate, seconds, fallbackEgg, ramp);
  const total = rate * seconds;
  let left = total;
  let egg = fallbackEgg;
  let lastTE: number | null = null;
  while (left > 0) {
    let best = -1;
    let bestCost = Infinity;
    for (const e of GREEDY_IDX) {
      const t = countTE(at[e]);
      if (t >= MAX_TE) continue;
      const cost = Math.max(0, TE_BREAKPOINTS[t] - at[e]);
      if (cost < bestCost) {
        bestCost = cost;
        best = e;
      }
    }
    if (best < 0) {
      at[egg] += left;
      break;
    }
    egg = best;
    if (bestCost <= left) {
      at[best] += bestCost;
      left -= bestCost;
      lastTE = (total - left) / rate;
    } else {
      at[best] += left;
      left = 0;
    }
  }
  return { delivered: at, egg, lastTE };
}

/** `spreadLaying` with habs that fill: the same eggs in the same order, each charged its time on its own ramp. */
function spreadOnRamp(at: number[], rate: number, seconds: number, fallbackEgg: number, ramp: FarmRamp) {
  const spent = [...ramp.spent];
  let left = seconds;
  let egg = fallbackEgg;
  let lastTE: number | null = null;
  while (left > 0) {
    const [next] = greedyOrder(at, GREEDY_IDX, 1);
    if (next !== undefined) egg = next;
    const start = rampEggs(spent[egg], rate, ramp.fill);
    const threshold = next === undefined ? Infinity : TE_BREAKPOINTS[countTE(at[egg])];
    const wait = next === undefined ? Infinity : Math.max(0, rampSeconds(start + threshold - at[egg], rate, ramp.fill) - spent[egg]);
    if (wait > left) {
      at[egg] += rampEggs(spent[egg] + left, rate, ramp.fill) - start;
      break;
    }
    at[egg] = threshold;
    spent[egg] += wait;
    left -= wait;
    lastTE = seconds - left;
  }
  return { delivered: at, egg, lastTE };
}

/** The egg the farm is on when a build's waits begin (EGG_ORDER index): K3's kindness, or H1's humility. */
export function firstWaitEgg(p: BuildParams): number {
  return p.firstEgg ?? (p.humilityFirst ? HUMILITY_FIRST_IDX : WAIT_IDX)[0];
}

/** Where a build's farm is on its hab ramp once `end` eggs are delivered (when its waits begin, without). */
export function rampAfter(p: BuildParams, end: ArrayLike<number> = p.delivered): FarmRamp | undefined {
  const fill = p.fillSeconds;
  if (!fill) return undefined;
  const first = firstWaitEgg(p);
  const spent = p.delivered.map((d, e) => {
    const from = e === first ? (p.filledSeconds ?? 0) : 0;
    const eggs = Math.max(0, end[e] - d);
    return eggs > 0 ? rampSeconds(rampEggs(from, p.peakELR, fill) + eggs, p.peakELR, fill) : from;
  });
  return { fill, spent };
}

/** The fastest of a start's builds to `target` (least time, the first of equals), or null. */
export function bestTailTo(
  builds: BuildParams[],
  target: number,
  lateBy = 0,
  sched?: TailSchedule
): (Tail & { build: BuildParams }) | null {
  let best: (Tail & { build: BuildParams }) | null = null;
  for (const b of builds) {
    const t = tailTo(b, target, lateBy, sched);
    if (t && (!best || t.seconds < best.seconds)) best = { ...t, build: b };
  }
  return best;
}

/** `distributeTargetTE`'s own egg order, which breaks ties, as EGG_ORDER positions. */
const GREEDY_IDX = [0, 2, 3, 4, 1];
/** The four eggs after kindness, in the order they wait (C4, I2, R2, H2), as EGG_ORDER positions. */
const OTHERS_IDX = [0, 2, 3, 4];
const KIND = 1;
const MAX_TE = TE_BREAKPOINTS.length;

/** `countTEThresholdsPassed` by halving. */
function countTE(d: number): number {
  let lo = 0;
  let hi = MAX_TE;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (d >= TE_BREAKPOINTS[mid]) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * TE with a fraction: the TE the eggs have passed, plus how far the egg nearest its next threshold
 * is toward it. Never a whole TE more than is earned (summing every egg's fraction would be). For
 * showing how far past a stop a route is, never for the search.
 */
export function exactTE(delivered: ArrayLike<number>): number {
  let te = 0;
  let nearest = 0;
  for (let e = 0; e < 5; e++) {
    const d = delivered[e] || 0;
    const n = countTE(d);
    te += n;
    if (n < MAX_TE) {
      const from = n > 0 ? TE_BREAKPOINTS[n - 1] : 0;
      nearest = Math.max(nearest, Math.min(1, Math.max(0, d - from) / (TE_BREAKPOINTS[n] - from)));
    }
  }
  return te + Math.min(nearest, 0.999);
}

/** `timeToEarnTE`, the same arithmetic. */
function teWait(d: number, rate: number, n: number): number {
  if (n <= 0) return 0;
  if (rate <= 0) return Infinity;
  const target = countTE(d) + n;
  if (target > MAX_TE) return Infinity;
  return Math.max(0, (TE_BREAKPOINTS[target - 1] - d) / rate + 0.001);
}

/**
 * The order `distributeTargetTE` hands out TEs one at a time from these counts (cheapest next
 * threshold first, ties to its own egg order), among `eggs` only, up to `max` of them.
 */
function greedyOrder(delivered: ArrayLike<number>, eggs: number[], max: number): Int8Array {
  const targets = [0, 0, 0, 0, 0];
  const at = [0, 0, 0, 0, 0];
  for (let e = 0; e < 5; e++) {
    at[e] = delivered[e] || 0;
    targets[e] = countTE(at[e]);
  }
  const order = GREEDY_IDX.filter(e => eggs.includes(e));
  const out = new Int8Array(max);
  let n = 0;
  while (n < max) {
    let best = -1;
    let bestCost = Infinity;
    for (const e of order) {
      const t = targets[e];
      if (t >= MAX_TE) continue;
      const cost = Math.max(0, TE_BREAKPOINTS[t] - at[e]);
      if (cost < bestCost) {
        bestCost = cost;
        best = e;
      }
    }
    if (best < 0) break;
    targets[best]++;
    at[best] = TE_BREAKPOINTS[targets[best] - 1];
    out[n++] = best;
  }
  return out.subarray(0, n);
}

/** A sweep's objects and array headers beyond the arrays' own bytes, for the cache's budget. */
const SWEEP_OVERHEAD = 4500;

/** Every target's tail from one build at once (`sweepTails`); index = target - `from`. */
export interface TailSweep {
  from: number;
  to: number;
  /** Seconds to each target; NaN where it cannot be reached. */
  seconds: Float64Array;
  endTE: Int16Array;
  /** The end egg counts for index `i` (EGG_ORDER), written into `out`. */
  deliveredInto(i: number, out: number[] | Float64Array): void;
  /** About what it holds in memory, bytes. */
  bytes: number;
}

/**
 * `tailTo` for every target from `lowest` (default: one above where the counts stand) up to `top` in
 * one pass, the same numbers to the last bit. The goal-sharing `tailTo` redoes per target hands out
 * TEs cheapest first, so it is worked out once: kindness's share of a goal m TEs up is how many of the
 * first m go to kindness, and the other four take the first TEs of the same order without kindness.
 */
export function sweepTails(p: BuildParams, top: number, lateBy = 0, lowest?: number, sched?: TailSchedule): TailSweep {
  if (sched && sched.availability.weekOpen) return datesSweep(p, top, lateBy, lowest, sched);
  if (sched || p.fillSeconds) return scheduledSweep(p, top, lateBy, lowest, sched);
  const d = p.delivered;
  const c = [0, 0, 0, 0, 0];
  let now = 0;
  for (let e = 0; e < 5; e++) {
    c[e] = countTE(d[e] || 0);
    now += c[e];
  }
  const from = Math.min(now + 1, lowest ?? now + 1);
  const to = Math.max(from - 1, top);
  const n = to - from + 1;
  const seconds = new Float64Array(Math.max(0, n)).fill(NaN);
  const endTE = new Int16Array(Math.max(0, n));
  // Worked out here rather than in a closure over this function's arrays, which would keep them all.
  const ends = new Float64Array(5 * Math.max(0, n));
  if (n <= 0) return { from, to, seconds, endTE, deliveredInto: () => {}, bytes: SWEEP_OVERHEAD };

  const span = Math.max(0, to - now);
  const all = greedyOrder(d, GREEDY_IDX, span);
  // Leaving kindness out does not reorder the rest: each egg's thresholds are its own.
  const others = all.filter(e => e !== KIND);
  // kind[m]: kindness's TEs among the first m; per[e * (L + 1) + m]: egg e's among the first m of theirs.
  const kind = new Int16Array(all.length + 1);
  for (let i = 0; i < all.length; i++) kind[i + 1] = kind[i] + (all[i] === KIND ? 1 : 0);
  const L = others.length;
  const per = new Int16Array(5 * (L + 1));
  for (let i = 0; i < L; i++) {
    for (const e of OTHERS_IDX) per[e * (L + 1) + i + 1] = per[e * (L + 1) + i] + (others[i] === e ? 1 : 0);
  }
  const othersNow = c[0] + c[2] + c[3] + c[4];
  const saleEnd = p.saleEnd - lateBy;
  const rate = p.peakELR;
  const dk0 = d[KIND] || 0;
  const mandatory = Math.max(0, saleEnd - p.waitStart);

  // Each (egg, count asked of it) is worked out once; every target adds them up in the same order.
  const kWait = new Float64Array(all.length + 1).fill(NaN);
  const kEggs = new Float64Array(all.length + 1);
  const kTE = new Int16Array(all.length + 1);
  const kindFor = (need: number): boolean => {
    if (!Number.isNaN(kWait[need])) return Number.isFinite(kWait[need]);
    let wait = mandatory;
    if (need > 0) {
      const tw = teWait(dk0, rate, need);
      if (!Number.isFinite(tw)) {
        kWait[need] = Infinity;
        return false;
      }
      wait = Math.max(wait, tw);
    }
    kWait[need] = wait;
    kEggs[need] = wait > 0 ? dk0 + rate * wait : dk0;
    kTE[need] = countTE(kEggs[need]);
    return true;
  };
  const oWait = new Float64Array(5 * (L + 1)).fill(NaN);
  const oEggs = new Float64Array(5 * (L + 1));
  const oTE = new Int16Array(5 * (L + 1));
  const otherFor = (e: number, need: number): boolean => {
    const at = e * (L + 1) + need;
    if (!Number.isNaN(oWait[at])) return Number.isFinite(oWait[at]);
    const de = d[e] || 0;
    const tw = need > 0 ? teWait(de, rate, need) : 0;
    if (!Number.isFinite(tw)) {
      oWait[at] = Infinity;
      return false;
    }
    oWait[at] = tw;
    oEggs[at] = need > 0 && tw > 0 ? de + rate * tw : de;
    oTE[at] = countTE(oEggs[at]);
    return true;
  };

  for (let target = from; target <= to; target++) {
    const m = Math.max(0, target - now);
    if (m > all.length) break;
    // K3: the later of the sale ending and kindness's share.
    const needK = kind[m];
    if (!kindFor(needK)) continue;
    let t = p.waitStart;
    if (kWait[needK] > 0) t += kWait[needK];
    // C4, I2, R2, H2: the rest of the goal, with kindness where it ended.
    const left = target - kTE[needK] - othersNow;
    if (left > L) continue;
    let ok = true;
    let total = kTE[needK];
    for (const e of OTHERS_IDX) {
      const need = left > 0 ? per[e * (L + 1) + left] : 0;
      if (!otherFor(e, need)) {
        ok = false;
        break;
      }
      const at = e * (L + 1) + need;
      if (need > 0 && oWait[at] > 0) t += oWait[at];
      total += oTE[at];
    }
    if (!ok || total < target) continue;
    const i = target - from;
    seconds[i] = t;
    endTE[i] = total;
    for (const e of OTHERS_IDX) ends[i * 5 + e] = oEggs[e * (L + 1) + (left > 0 ? per[e * (L + 1) + left] : 0)];
    ends[i * 5 + KIND] = kEggs[needK];
  }
  // A target it can't reach reads as the counts asked of nothing.
  for (let i = 0; i < n; i++) {
    if (!Number.isNaN(seconds[i])) continue;
    for (const e of OTHERS_IDX) ends[i * 5 + e] = oEggs[e * (L + 1)];
    ends[i * 5 + KIND] = kEggs[0];
  }
  return {
    from,
    to,
    seconds,
    endTE,
    deliveredInto: deliveredFrom(ends),
    bytes: SWEEP_OVERHEAD + seconds.byteLength + endTE.byteLength + ends.byteLength,
  };
}

/**
 * A table built for an availability schedule (header `availability`, buildTable/availability.ts):
 * the leg's start (unix seconds) and the table's schedule laid out from the search's start. TE-phase
 * shifts then wait for the schedule, which depends on when each one falls, so the goal-sharing
 * shortcuts above don't hold: each target runs the simulator-matched `tailTo` of buildTable/cell.ts
 * (buildTable/availability.spec.ts checks it against runAscension).
 */
/**
 * Whether a tail of `seconds` from `sched.start` ends before the first Unavailable stretch after its build
 * (`waitStart`), when its schedule holds for nothing but dates: then no shift is held, and the plain tail is
 * exactly the answer (the fast path, with every answer it gave before dates existed).
 */
function datesMiss(p: BuildParams, sched: TailSchedule, seconds: number): boolean {
  const from = sched.start + Math.max(0, p.waitStart);
  const end = sched.start + seconds;
  if (!(end > from)) return true;
  const blocked = blockedThrough(sched.availability, end, 'shift');
  // The first stretch that ends after the build is done: is it past the tail's end?
  let i = Math.max(0, spanIndexAt(from, blocked));
  while (i < blocked.length && blocked[i][1] <= from) i++;
  return i >= blocked.length || blocked[i][0] >= end;
}

/**
 * `sweepTails` when only the player's dates hold shifts: the plain sweep, with the scheduled tail worked out
 * only for the targets whose plain tail reaches an Unavailable date (the rest can't be held, so they're exact).
 */
function datesSweep(p: BuildParams, top: number, lateBy: number, lowest: number | undefined, sched: TailSchedule): TailSweep {
  const plain = sweepTails(p, top, lateBy, lowest);
  const n = plain.seconds.length;
  let last = 0;
  for (let i = 0; i < n; i++) if (plain.seconds[i] > last) last = plain.seconds[i];
  if (datesMiss(p, sched, last)) return plain;
  const seconds = Float64Array.from(plain.seconds);
  const endTE = Int16Array.from(plain.endTE);
  const ends = new Float64Array(5 * n);
  const tmp = [0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    plain.deliveredInto(i, tmp);
    for (let e = 0; e < 5; e++) ends[i * 5 + e] = tmp[e];
  }
  let now = 0;
  for (let e = 0; e < 5; e++) now += countTE(p.delivered[e] || 0);
  const tails = scheduledTails(p, lateBy, sched, plain.to - now);
  for (let i = 0; i < n; i++) {
    // NaN (can't be reached) stays: holds only lay more eggs on an egg already counted.
    if (Number.isNaN(plain.seconds[i]) || datesMiss(p, sched, plain.seconds[i])) continue;
    const t = tails(plain.from + i);
    if (!t) {
      seconds[i] = NaN;
      continue;
    }
    seconds[i] = t.seconds;
    endTE[i] = t.endTE;
    for (let e = 0; e < 5; e++) ends[i * 5 + e] = t.delivered[e];
  }
  return {
    from: plain.from,
    to: plain.to,
    seconds,
    endTE,
    deliveredInto: deliveredFrom(ends),
    bytes: SWEEP_OVERHEAD + seconds.byteLength + endTE.byteLength + ends.byteLength,
  };
}

export interface TailSchedule {
  availability: CompiledAvailability;
  start: number;
}

/** Wait orders as EGG_ORDER positions: K3's (Kindness first), or H1's when it does the build wait. */
const WAIT_IDX = [1, 0, 2, 3, 4];
const HUMILITY_FIRST_IDX = [4, 1, 0, 2, 3];

/**
 * buildTable/cell.ts `tailTo` with a schedule, in this file's arithmetic, for every target up to
 * `now + span`: each egg's share of the goal is the greedy order among the eggs not yet waited on (what
 * `distributeTargetTE` hands out), and a shift the schedule blocks waits, laying on the egg the farm is
 * on, then shares again. An egg's counts change only on its own turn or while held on after it, and
 * it shares in nothing by then, so each step's greedy order is the same for every target and is
 * worked out once. scheduledTable.spec.ts checks it against cell.ts's version.
 *
 * Builds with `fillSeconds` come here with or without a schedule: each shift empties the habs, so the
 * order matters and each wait climbs its own ramp.
 */
function scheduledTails(p: BuildParams, lateBy: number, sched: TailSchedule | undefined, span: number): (target: number) => Tail | null {
  const d0 = [0, 1, 2, 3, 4].map(e => p.delivered[e] || 0);
  const rate = p.peakELR;
  const saleEnd = p.saleEnd - lateBy;
  const first = firstWaitEgg(p);
  const usual = p.humilityFirst ? HUMILITY_FIRST_IDX : WAIT_IDX;
  const order = usual[0] === first ? usual : [first, ...usual.filter(e => e !== first)];
  const fill = p.fillSeconds ?? 0;
  const layFor = (from: number, seconds: number): number =>
    fill ? rampEggs(from + seconds, rate, fill) - rampEggs(from, rate, fill) : rate * seconds;
  const waitFor = (d: number, n: number, from: number): number => {
    const flat = teWait(d, rate, n);
    if (!fill || !Number.isFinite(flat)) return flat;
    const eggs = TE_BREAKPOINTS[countTE(d) + n - 1] - d;
    return Math.max(0, rampSeconds(rampEggs(from, rate, fill) + eggs, rate, fill) - from + 0.001);
  };
  // counts[k][m]: order[k]'s TEs among the first m of the greedy order over order[k..].
  const counts = order.map((egg, k) => {
    const list = greedyOrder(d0, order.slice(k), Math.max(0, span));
    const c = new Int16Array(list.length + 1);
    for (let i = 0; i < list.length; i++) c[i + 1] = c[i] + (list[i] === egg ? 1 : 0);
    return c;
  });
  return (target: number) => {
    const d = d0.slice();
    let current = first;
    let t = p.waitStart;
    // Seconds since the farm's habs were empty.
    let filled = p.filledSeconds ?? 0;
    const share = (k: number): number => {
      let total = 0;
      for (let e = 0; e < 5; e++) total += countTE(d[e]);
      const left = target - total;
      if (left <= 0) return 0;
      const c = counts[k];
      return c[Math.min(left, c.length - 1)];
    };
    for (let k = 0; k < 5; k++) {
      const egg = order[k];
      let need = share(k);
      if (sched && egg !== current && need > 0) {
        const at = sched.start + t;
        const held = nextAllowedAt(sched.availability, at, 'shift') - at;
        if (held > 0) {
          d[current] += layFor(filled, held);
          t += held;
          filled += held;
          need = share(k);
        }
      }
      if (egg !== current && need > 0) filled = 0;
      let wait = egg === first ? Math.max(0, saleEnd - t) : 0;
      if (need > 0) {
        const tw = waitFor(d[egg], need, filled);
        if (!Number.isFinite(tw)) return null;
        wait = Math.max(wait, tw);
      }
      if (wait > 0) {
        d[egg] += layFor(filled, wait);
        t += wait;
        filled += wait;
      }
      if (need > 0 || egg === first) current = egg;
    }
    let total = 0;
    for (let e = 0; e < 5; e++) total += countTE(d[e]);
    return total >= target ? { seconds: t, endTE: total, delivered: d } : null;
  };
}

function scheduledTail(p: BuildParams, target: number, lateBy: number, sched?: TailSchedule): Tail | null {
  let now = 0;
  for (let e = 0; e < 5; e++) now += countTE(p.delivered[e] || 0);
  return scheduledTails(p, lateBy, sched, target - now)(target);
}

/** `sweepTails` with a schedule or hab growth: every target in turn (slower; only those come here). */
function scheduledSweep(p: BuildParams, top: number, lateBy: number, lowest: number | undefined, sched?: TailSchedule): TailSweep {
  let now = 0;
  for (let e = 0; e < 5; e++) now += countTE(p.delivered[e] || 0);
  const from = Math.min(now + 1, lowest ?? now + 1);
  const to = Math.max(from - 1, top);
  const n = Math.max(0, to - from + 1);
  const seconds = new Float64Array(n).fill(NaN);
  const endTE = new Int16Array(n);
  const ends = new Float64Array(5 * n);
  const tails = scheduledTails(p, lateBy, sched, to - now);
  // A target it can't reach reads as the eggs after the build's own waits (the counts asked of nothing).
  const nothing = tails(now)?.delivered ?? p.delivered;
  for (let i = 0; i < n; i++) {
    const t = tails(from + i);
    if (t) {
      seconds[i] = t.seconds;
      endTE[i] = t.endTE;
    }
    const d = t?.delivered ?? nothing;
    for (let e = 0; e < 5; e++) ends[i * 5 + e] = d[e];
  }
  return { from, to, seconds, endTE, deliveredInto: deliveredFrom(ends), bytes: SWEEP_OVERHEAD + seconds.byteLength + endTE.byteLength + ends.byteLength };
}

/** `deliveredInto` in a scope of its own, so it keeps `ends` and nothing else. */
function deliveredFrom(ends: Float64Array): TailSweep['deliveredInto'] {
  return (i, out) => {
    for (let e = 0; e < 5; e++) out[e] = ends[i * 5 + e];
  };
}

const offsetByDay = new Map<number, number | null>();
const offsetAtDayStart = new Map<number, number>();
const offsetByHour = new Map<number, number>();
function dayStartOffset(day: number): number {
  let o = offsetAtDayStart.get(day);
  if (o === undefined) {
    o = getTimezoneOffsetAt(PACIFIC_TIMEZONE, day * 86400);
    offsetAtDayStart.set(day, o);
  }
  return o;
}
/** Pacific's offset from UTC, asked of the (slow) date formatter once per day, and per hour only on
 *  the two days a year it changes. */
function pacificOffset(unixSeconds: number): number {
  const day = Math.floor(unixSeconds / 86400);
  let whole = offsetByDay.get(day);
  if (whole === undefined) {
    const a = dayStartOffset(day);
    const b = dayStartOffset(day + 1);
    whole = a === b ? a : null;
    offsetByDay.set(day, whole);
  }
  if (whole !== null) return whole;
  const h = Math.floor(unixSeconds / 3600);
  let offset = offsetByHour.get(h);
  if (offset === undefined) {
    offset = getTimezoneOffsetAt(PACIFIC_TIMEZONE, h * 3600);
    offsetByHour.set(h, offset);
  }
  return offset;
}

/** The Pacific hour of the week an instant falls in, 0 = Monday 00:00 Pacific. */
export function pacificHourOfWeek(unixSeconds: number): number {
  const local = unixSeconds + pacificOffset(unixSeconds);
  // 1970-01-01 was a Thursday: shift so the week starts on Monday.
  const hours = Math.floor(local / 3600) + 3 * 24;
  return ((hours % WEEK_HOURS) + WEEK_HOURS) % WEEK_HOURS;
}
