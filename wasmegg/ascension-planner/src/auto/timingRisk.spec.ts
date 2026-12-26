import { describe, expect, test } from 'vitest';
import { startStateAt } from '@/buildTable/cell';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { hourStart } from '@/buildTable/prefixReuse';
import { runUntilShift } from '@/auto/ascension';
import { runC3 } from '@/auto/shifts/c3';
import { getBuildPhaseEndForSaleCount } from 'lib/planners/events';
import { runStep } from './simHarness';
import { saleSlacks } from './saleSlack';
import { analyzeStart, analyzeTimingRisk, replayC3, type TimingRiskInput } from './timingRisk';
import type { SimulationContext } from './types';

/** Friday 9:00 Pacific, as the Research Sale starts. */
const FRI9 = 4 * 24 + 9;

function planFor(te: number, target: number, hour: number, key: string, extra: Partial<SimulationContext> = {}) {
  const startTime = hourStart(hour);
  const startState = startStateAt(maxedBaseState(), te);
  const context: SimulationContext = { ...maxedContext(), ascensionStartTime: startTime, planStartOffset: 0, ...extra };
  const plan = runStep(startState, context, startTime, te, target).find(v => v.key === key);
  if (!plan) throw new Error(`no ${key} build`);
  // As the page posts it to the worker: plain JSON.
  const input: TimingRiskInput = JSON.parse(
    JSON.stringify({
      startState,
      context,
      startTime,
      targetTE: target,
      saleCount: Number(key[0]),
      tier13: key.endsWith('tier13'),
      plan: plan.summary,
    })
  );
  return { plan, input };
}

describe.each([
  ['each level as it is affordable', false],
  ['research instructions', true],
])('2-sale build at 250 TE, %s', (_name, researchInstructions) => {
  const { plan, input } = planFor(250, 300, FRI9, '2-sale-tier13', { researchInstructions });
  const c3End = getBuildPhaseEndForSaleCount(input.startTime, 2);

  test('slack: one entry per sale, the last one final', () => {
    const sales = saleSlacks(plan.actions, input.startTime);
    expect(sales.map(s => s.isFinal)).toEqual([false, true]);
    expect(sales[1].end).toBe(c3End);
    for (const s of sales) {
      expect(s.slackSeconds).toBeGreaterThanOrEqual(0);
      // The time left after the last purchase, and the bank left with it.
      const last = s.purchases.at(-1)!;
      expect(s.slackSeconds).toBeCloseTo(s.end - last.at + last.bankSeconds, 3);
    }
  });

  test('replaying C3 in full ends where C3 did', () => {
    const pre = runUntilShift(input.startState, input.context, 'C3');
    const c3 = runC3(pre.state, input.context, c3End, undefined, { attemptTier13Unlock: true });
    const replayed = replayC3(pre.state, c3.actions, input.context, Infinity);
    expect(replayed.researchLevels).toEqual(c3.endState.researchLevels);
    expect(replayed.lastStepTime).toBeCloseTo(c3.endState.lastStepTime!, 3);
    const spent = c3.actions.reduce((n, a) => n + (a.type === 'buy_research' ? a.cost : 0), 0);
    expect(Math.abs(replayed.bankValue - c3.endState.bankValue) / spent).toBeLessThan(1e-6);
  });

  test('analysis: each sale, the cushion and earlier starts', () => {
    const progress: number[] = [];
    const risk = analyzeTimingRisk(input, (done, total) => progress.push(done / total));
    expect(progress.at(-1)).toBe(1);

    const slacks = saleSlacks(plan.actions, input.startTime);
    expect(risk.sales.map(s => s.slackSeconds!)).toEqual(slacks.map(s => expect.closeTo(s.slackSeconds!, 3)));

    // A longer window never misses less, and nothing missed has no outcome.
    for (const s of risk.sales) {
      const levels = s.missed.map(m => m.levels);
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
      expect(s.missed.filter(m => m.levels === 0).every(m => m.outcome === null)).toBe(true);
    }
    // Being short by the final sale's slack is affordable without planning again, so the cushion is about
    // that long at least.
    expect(risk.cushionHours! + 1).toBeGreaterThanOrEqual(Math.min(72, risk.sales.at(-1)!.slackSeconds! / 3600));

    expect(risk.starts.map(s => s.offset)).toEqual([-3, -1, 1, 3]);
    expect(risk.starts.every(s => s.result !== null)).toBe(true);
    // An earlier start finishes no later than a later one.
    expect(risk.starts[0].result!.outcome.laterSeconds).toBeLessThan(risk.starts[3].result!.outcome.laterSeconds);
  });
});

test('refuses a plan its inputs no longer make', () => {
  const { input } = planFor(310, 340, FRI9, '1-sale-tier13');
  expect(() => analyzeTimingRisk({ ...input, plan: { ...input.plan, maxELR: input.plan.maxELR * 1.01 } })).toThrow(
    /no longer matches/
  );
});

test('a plan with no purchases uses no sale', () => {
  expect(saleSlacks([], hourStart(FRI9))).toEqual([]);
});

test('one start on its own: the plan itself is unchanged, and one past the final sale is impossible', () => {
  const { input } = planFor(310, 340, FRI9, '1-sale-tier13');
  const same = analyzeStart(input, 0).result!.outcome;
  expect(same.rateChange).toBe(0);
  expect(same.laterSeconds).toBeCloseTo(0, 3);
  expect(analyzeStart(input, 25).result).toBeNull();
});
