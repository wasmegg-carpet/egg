/**
 * Web Worker for AAP's "Analyze timing risk" (auto/timingRisk.ts): a dozen or more reruns of a build,
 * seconds in all, so the page stays responsive. One analysis per worker; stop it by terminating it.
 */
import {
  analyzeStart,
  analyzeTimingRisk,
  type OtherStart,
  type TimingRisk,
  type TimingRiskInput,
} from '@/auto/timingRisk';

export interface TimingRiskRequest {
  input: TimingRiskInput;
  /** Only this start, in hours from the plan's, instead of the whole analysis. */
  startOffset?: number;
}

export type TimingRiskResponse =
  | { type: 'start'; start: OtherStart }
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; risk: TimingRisk }
  | { type: 'error'; message: string };

// `Worker`, not `DedicatedWorkerGlobalScope`: see researchCalc.worker.ts (dom and webworker libs clash).
const ctx = self as unknown as Worker;

ctx.onmessage = (event: MessageEvent<TimingRiskRequest>) => {
  const post = (message: TimingRiskResponse) => ctx.postMessage(message);
  const { input, startOffset } = event.data;
  try {
    if (startOffset !== undefined) {
      post({ type: 'start', start: analyzeStart(input, startOffset) });
      return;
    }
    const risk = analyzeTimingRisk(input, (done, total) => post({ type: 'progress', done, total }));
    post({ type: 'result', risk });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
