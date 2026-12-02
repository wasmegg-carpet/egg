/**
 * Comparing builds of one ascension that all end at the same moment (an end-time override). Their
 * durations are equal, so what differs is how far each one got: TE first, then eggs delivered, since
 * equal TE can hide up to a whole TE's worth of laying.
 */
import type { AscensionSummary } from '@/auto/types';

type Progress = Pick<AscensionSummary, 'endTE' | 'eggsDelivered'>;

/** Eggs delivered across all five virtue eggs when the ascension ends. */
export function totalEggsDelivered(summary: Progress): number {
  return Object.values(summary.eggsDelivered).reduce((a, b) => a + (b || 0), 0);
}

/** Positive when `a` is further along than `b` at the shared deadline, 0 when they are level. */
export function compareProgress(a: Progress, b: Progress): number {
  return a.endTE - b.endTE || totalEggsDelivered(a) - totalEggsDelivered(b);
}

/** Seconds of laying `build` is behind `reference`, at `reference`'s delivery rate (negative: ahead). */
export function layingBehindSeconds(build: Progress, reference: Progress & Pick<AscensionSummary, 'maxELR'>): number {
  if (!(reference.maxELR > 0)) return 0;
  return (totalEggsDelivered(reference) - totalEggsDelivered(build)) / reference.maxELR;
}
