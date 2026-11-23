/**
 * Test harness: one ascension step exactly as `useAscensionGenerator.ts` runs it (C1..R1 once, every
 * C3 variant, each finished from H1), without the stores. Used by the golden spec, which pins the
 * simulator's output, and by the availability scenario specs.
 */
import { createHash } from 'node:crypto';
import { deriveNextStartState, runAscensionFromC3Variant, runUntilShift } from '@/auto/ascension';
import { runC3Variants } from '@/auto/shifts/c3';
import { TIER_13_MIN_STARTING_TE } from '@/buildTable/cell';
import { prestigeStartAt } from '@/auto/shifts/helpers/availability';
import type { Action } from '@/types/actions/meta';
import type { AscensionSummary, EngineState, SimulationContext } from '@/auto/types';

export interface StepVariant {
  key: string;
  actions: Action[];
  summary: AscensionSummary;
}

/** Every build variant of one ascension from `state` at `start` (unix seconds) to `targetTE`. */
export function runStep(
  state: EngineState,
  baseContext: SimulationContext,
  start: number,
  startTE: number,
  targetTE: number
): StepVariant[] {
  const context: SimulationContext = { ...baseContext, ascensionStartTime: start, planStartOffset: 0 };
  if (context.availability && prestigeStartAt(context, start) !== start) {
    throw new Error('runStep: start in blocked time; pass prestigeStartAt(context, start)');
  }
  const pre = runUntilShift(state, context, 'C3');
  const preC3 = { actions: pre.actions, state: pre.state, elapsedSeconds: pre.elapsedSeconds };
  const variants = runC3Variants(pre.state, context, 3, startTE < TIER_13_MIN_STARTING_TE).filter(v => !v.impossible);
  return variants.map(v => {
    const key = `${v.saleCount}-sale${v.attemptTier13Unlock ? '-tier13' : ''}`;
    const r = runAscensionFromC3Variant(state, preC3, v, context, start, 'asc', targetTE);
    return { key, actions: r.actions, summary: r.summary };
  });
}

/** The fastest variant (the generator's default pick when nothing is overridden). */
export function fastest(variants: StepVariant[]): StepVariant {
  return variants.reduce((a, b) => (b.summary.endTime < a.summary.endTime ? b : a));
}

/** The next ascension's start state after `prev`, as the generator chains them. */
export function nextState(prev: AscensionSummary, base: EngineState): EngineState {
  return deriveNextStartState(prev, base);
}

/** Keys that differ run to run (random ids, wall-clock stamps), dropped before hashing. */
const VOLATILE = new Set(['id', 'timestamp', 'dependsOn', 'dependents']);

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) if (!VOLATILE.has(k)) out[k] = stable((value as Record<string, unknown>)[k]);
    return out;
  }
  return value;
}

/** A digest of everything an action list says, end states included. Equal digests: identical plans. */
export function digest(actions: Action[]): string {
  return createHash('sha256').update(JSON.stringify(stable(actions))).digest('hex').slice(0, 16);
}
