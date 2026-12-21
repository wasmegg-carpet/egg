/**
 * Golden spec: pins the simulator's output on the maxed account, so work that must not change a plan
 * without an availability schedule (lib/availability/PLAN.md) can prove it didn't. A digest changing
 * here means some plan changed: if that was meant, update the snapshot in the same commit and say why.
 */
import { describe, expect, test } from 'vitest';
import { startStateAt } from '@/buildTable/cell';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { hourStart } from '@/buildTable/prefixReuse';
import { digest, fastest, nextState, runStep } from './simHarness';

/** Start hours in the reference week (Monday 00:00 PT = 0): quiet, just before the sale, in the
 *  sale, in the boost, midweek afternoon. */
const HOURS = { mon0: 0, fri5: 4 * 24 + 5, fri12: 4 * 24 + 12, mon10: 10, wed14: 2 * 24 + 14 };

describe('golden: one ascension, every variant', () => {
  const cases: [string, number, number, number, boolean][] = [
    ['150→200 Mon 00:00', 150, 200, HOURS.mon0, false],
    ['150→200 Fri 05:00', 150, 200, HOURS.fri5, false],
    ['250→300 Fri 12:00', 250, 300, HOURS.fri12, false],
    ['250→300 Mon 10:00', 250, 300, HOURS.mon10, false],
    ['200→260 Wed 14:00 defer', 200, 260, HOURS.wed14, true],
  ];
  test.each(cases)('%s', (_name, te, target, hour, defer) => {
    const variants = runStep(startStateAt(maxedBaseState(), te), maxedContext(undefined, defer), hourStart(hour), te, target);
    const out = variants.map(v => ({
      key: v.key,
      actions: v.actions.length,
      endTE: v.summary.endTE,
      seconds: Math.round(v.summary.totalDurationSeconds * 1000) / 1000,
      digest: digest(v.actions),
    }));
    expect(out).toMatchSnapshot();
  }, 120_000);
});

describe('golden: a two-ascension chain', () => {
  test('180→220→260 from Tue 09:00', () => {
    const base = maxedBaseState();
    const a1 = fastest(runStep(startStateAt(base, 180), maxedContext(), hourStart(24 + 9), 180, 220));
    const a2 = fastest(runStep(nextState(a1.summary, base), maxedContext(), a1.summary.endTime, a1.summary.endTE, 260));
    expect([a1, a2].map(a => ({ key: a.key, endTime: a.summary.endTime, endTE: a.summary.endTE, digest: digest(a.actions) }))).toMatchSnapshot();
  }, 120_000);
});
