// The total gem budget (`PlanProblem.gemBudget`, SPEC.md section 19): what every launch of the plan costs, summed,
// and not what any one ship may. Priced off the real ships, whose costs span 28 orders of magnitude.

import { describe, expect, it } from 'vitest';
import { perfectShipsConfig } from 'lib';
import { buildRecipeDag } from '@/lib';
import { enumerateLaunchOptions } from 'lib/mission-optimizer/problem-inputs';
import { capacityVariants } from 'lib/mission-optimizer/capacity';
import { STEERING_PRECISION, evaluateCounts, exceedsGemBudget } from 'lib/mission-optimizer/solver/evaluator';
import { loadHighs } from 'lib/mission-optimizer/solver/highs';
import { buildOaMilp, effectiveQs, gemCapIsSlack, gemCoefficients, scaleLps } from 'lib/mission-optimizer/solver/milp';
import { buildModel } from 'lib/mission-optimizer/solver/model';
import { DEFAULT_TUNING, solveWith } from 'lib/mission-optimizer/solver/solve';
import { normalizeProblem, type PlanProblem } from 'lib/mission-optimizer/solver/types';
import type { LaunchOption, OptimizerSolution } from 'lib/mission-optimizer/types';
import { CUBE_RUN, craftDag, makeOpt, optimize } from './spec-helpers';

const HOUR = 3600;
const DAY = 24 * HOUR;

// One Atreggies costs 4.19e38 gems and one Henerprise 3.1e35.
const ATREGGIES = 419e36;

const costOf = (solution: OptimizerSolution) =>
  solution.choiceHistory.reduce((total, c) => total + c.numShipsLaunched * c.ship.virtueGemCost, 0);

const priced = (opt: LaunchOption, cost: number): LaunchOption => ({ ...opt, cost });

function problemOf(options: LaunchOption[], over: Partial<PlanProblem> = {}): PlanProblem {
  return {
    options,
    dag: craftDag(0.1),
    targets: ['A'],
    fuelCapacity: 1e6,
    timeCapacityPerSlot: 10 * HOUR,
    slots: 3,
    ownedStock: new Map(),
    ...over,
  };
}

describe('the total gem budget on the real menu', () => {
  const dag = buildRecipeDag(['puzzle-cube-4'], 30);
  // Fuel enough for the dear ships, which the default run's tank is not.
  const run = (gemBudget?: number, over = {}) =>
    optimize(CUBE_RUN, perfectShipsConfig, dag, new Map(), {
      fuelCapacity: 1e16,
      ...(gemBudget !== undefined && { gemBudget }),
      ...over,
    });

  it('holds what the whole plan costs, and a larger budget never does worse', async () => {
    const free = await run();
    expect(costOf(free)).toBeGreaterThan(2 * ATREGGIES);
    const budgets = [1e30, 1e36, 1.5 * ATREGGIES, 3 * ATREGGIES, 1e42];
    const plans = await Promise.all(budgets.map(b => run(b)));
    let last = 0;
    plans.forEach((plan, i) => {
      expect(costOf(plan)).toBeLessThanOrEqual(budgets[i] * (1 + 1e-9));
      expect(plan.jointProbability).toBeGreaterThanOrEqual(last * (1 - 1e-5));
      last = plan.jointProbability;
    });
    // A budget the plan never reaches changes nothing.
    expect(plans[4].jointProbability).toBeCloseTo(free.jointProbability, 9);
    // One of them binds on the total: it buys an Atreggies, and not the several a per-ship price limit would allow.
    const atreggies = (plan: OptimizerSolution) =>
      plan.choiceHistory.reduce((n, c) => n + (c.ship.virtueGemCost === ATREGGIES ? c.numShipsLaunched : 0), 0);
    expect(atreggies(plans[2])).toBeLessThanOrEqual(1);
    expect(atreggies(free)).toBeGreaterThan(1);
  }, 60_000);

  it('holds it with a sleep window, a 2x window and the fueling pad, a doubled launch costing what one does', async () => {
    const plan = await run(3 * ATREGGIES, {
      sleepSeconds: 8 * HOUR,
      eventWindowSeconds: DAY,
      fuelingRate: 1e9,
    });
    expect(plan.choiceHistory.length).toBeGreaterThan(0);
    expect(costOf(plan)).toBeLessThanOrEqual(3 * ATREGGIES * (1 + 1e-9));
  }, 60_000);

  it('writes the gem row for every budget, the prices of ships far below it left out as free', () => {
    const options = enumerateLaunchOptions(perfectShipsConfig, dag);
    for (const gemBudget of [1e15, 1e25, 1e33, 2 * ATREGGIES, 20 * ATREGGIES]) {
      const model = buildModel(
        problemOf(options, {
          dag,
          targets: ['puzzle-cube-4'],
          timeCapacityPerSlot: 30 * DAY,
          fuelCapacity: 1e16,
          gemBudget,
        })
      );
      expect(gemCapIsSlack(model)).toBe(false);
      const qs = effectiveQs(model);
      const milp = scaleLps(model, qs)(0);
      expect(milp.rowNames).toContain('gem');
      expect(() => buildOaMilp(model, qs, [1], DEFAULT_TUNING.sigmaGrid)).not.toThrow();
      const kept = gemCoefficients(model);
      const leftOut = model.groups.reduce((sum, g, i) => sum + (kept[i] === 0 ? g.gemFraction * g.cap : 0), 0);
      expect(leftOut).toBeLessThanOrEqual(1e-12);
    }
  });
});

describe('the total gem budget against every allocation there is', () => {
  // Small enough to enumerate: three ships, ten hours a slot.
  const menu = [
    priced(makeOpt(1, 2 * HOUR, [['B', 1]]), 1),
    priced(makeOpt(1, 3 * HOUR, [['B', 2.2]]), 4),
    priced(makeOpt(1, 5 * HOUR, [['B', 5]]), 11),
  ];

  // Whether these launches fit three slots of ten hours, by trying every slot for each.
  function packs(counts: readonly number[]): boolean {
    const hours = counts.flatMap((n, i) => new Array<number>(n).fill([2, 3, 5][i])).sort((a, b) => b - a);
    const load = [0, 0, 0];
    const place = (i: number): boolean =>
      i === hours.length ||
      load.some((l, k) => {
        if (l + hours[i] > 10 || load.indexOf(l) !== k) return false;
        load[k] += hours[i];
        const ok = place(i + 1);
        load[k] -= hours[i];
        return ok;
      });
    return place(0);
  }

  it.each([0, 1, 5, 12, 23, 40, 100])('budget %d', async gemBudget => {
    const solve = await loadHighs();
    const problem = problemOf(menu, { gemBudget });
    let best = 0;
    for (let a = 0; a <= 15; a++)
      for (let b = 0; b <= 9; b++)
        for (let c = 0; c <= 6; c++)
          if (a + 4 * b + 11 * c <= gemBudget && packs([a, b, c])) best = Math.max(best, a + 2.2 * b + 5 * c);
    const { allocation } = solveWith(problem, solve);
    expect(allocation[0] + 4 * allocation[1] + 11 * allocation[2]).toBeLessThanOrEqual(gemBudget);
    expect(allocation[0] + 2.2 * allocation[1] + 5 * allocation[2]).toBeCloseTo(best, 9);
  });

  it('counts a doubled launch once', async () => {
    const solve = await loadHighs();
    const window = 5 * HOUR;
    const options = capacityVariants(menu, window);
    const result = solveWith(problemOf([...options], { gemBudget: 12, eventWindowSeconds: window }), solve);
    const cost = result.allocation.reduce((sum, n, i) => sum + n * options[i].cost, 0);
    expect(cost).toBeLessThanOrEqual(12);
    // Twelve 1-gem ships, the three that go up inside the window in each slot doubled.
    const crafts = result.allocation.reduce((sum, n, i) => sum + n * (options[i].yieldVector.get('B') ?? 0), 0);
    expect(crafts).toBeCloseTo(2 * 9 + 3, 9);
  });
});

describe('the budget rule', () => {
  const normalized = (gemBudget?: number) =>
    normalizeProblem(problemOf([], gemBudget === undefined ? {} : { gemBudget }));

  it('is absent for no limit, and permits nothing when malformed', () => {
    expect('gemBudget' in normalized()).toBe(false);
    expect(buildModel(problemOf([])).gemBudget).toBe(Infinity);
    for (const bad of [NaN, -1, Infinity]) expect(normalized(bad).gemBudget).toBe(0);
    expect(normalized(5).gemBudget).toBe(5);
  });

  it('drops an unpriced ship only under a budget', () => {
    const options = [priced(makeOpt(1, HOUR, [['B', 1]]), NaN)];
    expect(buildModel(problemOf(options)).groups).toHaveLength(1);
    expect(buildModel(problemOf(options, { gemBudget: 5 })).groups).toHaveLength(0);
  });

  it('never lets a dearer ship stand in for a cheaper one', () => {
    // The second is better at everything but its price, so without a budget it dominates the first.
    const options = [priced(makeOpt(2, 2 * HOUR, [['B', 1]]), 1), priced(makeOpt(1, HOUR, [['B', 2]]), 3)];
    expect(buildModel(problemOf(options)).groups.map(g => g.members)).toEqual([[1]]);
    expect(buildModel(problemOf(options, { gemBudget: 5 })).groups).toHaveLength(2);
  });

  it('is what the judge holds a plan to as well', () => {
    const model = buildModel(problemOf([priced(makeOpt(1, HOUR, [['B', 1]]), 2)], { gemBudget: 5 }));
    expect(exceedsGemBudget(model, [2])).toBe(false);
    expect(exceedsGemBudget(model, [3])).toBe(true);
    expect(evaluateCounts(model, [2], STEERING_PRECISION).logJoint).toBeGreaterThan(-Infinity);
    expect(evaluateCounts(model, [3], STEERING_PRECISION).logJoint).toBe(-Infinity);
  });
});
