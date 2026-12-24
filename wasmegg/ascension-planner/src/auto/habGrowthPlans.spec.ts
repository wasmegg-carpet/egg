/**
 * Whole low-TE plans with hab growth, checked by replaying them through the manual planner's engine,
 * which works out population, money and TE waits on its own.
 */
import { describe, expect, test } from 'vitest';
import { startStateAt } from '@/buildTable/cell';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { hourStart } from '@/buildTable/prefixReuse';
import { simulate } from 'lib/planners/engine/simulate';
import { runAscensionFromC3Variant, runUntilShift } from './ascension';
import { habGrowthFor } from './habGrowth';
import { runC3Variants } from './shifts/c3';
import { fastest, runStep } from './simHarness';

const START = hourStart(3 * 24 + 6);

describe.concurrent('low-TE plans', () => {
  test.each([
    [50, 100],
    [70, 110],
  ])(
    '%i→%i holds up when replayed',
    (te, target) => {
      const base = startStateAt(maxedBaseState(), te);
      const context = { ...maxedContext(), habGrowth: habGrowthFor(te) };
      const plan = fastest(runStep(base, context, START, te, target));
      expect(plan.summary.endTE).toBeGreaterThanOrEqual(target);

      const replayContext = { ...context, ascensionStartTime: START, planStartOffset: 0 };
      const replay = simulate(plan.actions, replayContext, base);
      const seconds = replay.reduce((n, a) => n + (a.totalTimeSeconds || 0), 0);
      expect(Math.abs(seconds - plan.summary.totalDurationSeconds)).toBeLessThan(120);

      // Never spends money the farm hasn't made (float residue aside).
      for (const a of replay) expect(a.endState.bankValue).toBeGreaterThanOrEqual(-60 * a.endState.offlineEarnings - 1);

      // Each TE wait takes what the engine says it takes.
      const waits = plan.actions.map((a, i) => [a, replay[i]] as const).filter(([a]) => a.type === 'wait_for_te');
      expect(waits.length).toBeGreaterThan(3);
      for (const [a, r] of waits) expect(Math.abs(a.totalTimeSeconds - r.totalTimeSeconds)).toBeLessThan(60);
    },
    120_000
  );

  test('an end date is met exactly', () => {
    const base = startStateAt(maxedBaseState(), 50);
    const context = { ...maxedContext(), habGrowth: habGrowthFor(50), ascensionStartTime: START, planStartOffset: 0 };
    const pre = runUntilShift(base, context, 'C3');
    const variant = runC3Variants(pre.state, context, 1, true)[0];
    for (const days of [20, 33.3]) {
      const end = START + days * 86400;
      const { summary } = runAscensionFromC3Variant(
        base,
        { actions: pre.actions, state: pre.state, elapsedSeconds: pre.elapsedSeconds },
        variant,
        context,
        START,
        'a',
        undefined,
        end
      );
      expect(Math.abs(summary.endTime - end)).toBeLessThan(5);
      expect(summary.endTE).toBeGreaterThan(50);
    }
  }, 120_000);
});
