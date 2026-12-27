// Regressions for three solver findings: a merged group's cap follows the member it launches, a gem cap
// that cannot bind writes no row, and the MILP-free fallback runs whenever the search launches nothing.

import { describe, expect, it } from 'vitest';
import { buildModel } from 'lib/mission-optimizer/solver/model';
import { effectiveQs, gemCapIsSlack, scaleLps } from 'lib/mission-optimizer/solver/milp';
import { solveWith } from 'lib/mission-optimizer/solver/solve';
import { loadHighs } from 'lib/mission-optimizer/solver/highs';
import { craftDag, makeOpt } from '../unit/spec-helpers';
import type { LaunchOption } from 'lib/mission-optimizer/types';
import type { PlanProblem } from 'lib/mission-optimizer/solver/types';

function priced(opt: LaunchOption, cost: number): LaunchOption {
  return { ...opt, cost };
}

describe("a merged group's cap is its representative's", () => {
  // 0.12 and 0.12000000000000001 both divide 3 into a fraction of exactly 0.04, so they merge, but
  // `maxLaunches(3, ·)` floors them to 25 and 24. The group launches the cheaper one, so it may fly 25.
  it.each([
    ['cheap first', [0.12, 0.12000000000000001]],
    ['dear first', [0.12000000000000001, 0.12]],
  ])('%s', (_, costs) => {
    const problem: PlanProblem = {
      options: costs.map(cost => priced(makeOpt(1, 1, [['B', 1]]), cost)),
      dag: craftDag(0.1),
      targets: ['A'],
      fuelCapacity: 1e6,
      timeCapacityPerSlot: 1e6,
      slots: 3,
      ownedStock: new Map(),
      gemBudget: 3,
    };
    const model = buildModel(problem);
    expect(model.groups).toHaveLength(1);
    const [group] = model.groups;
    expect(problem.options[group.members[0]].cost).toBe(0.12);
    expect(group.cap).toBe(25);
  });
});

describe('a gem cap that cannot bind writes no row', () => {
  // Fractions 1e-40 and 0.01: no scale fits both inside HiGHS's window, so writing the row throws
  // RowRangeError. Each group is capped at 30 launches by time, 30 * (1e-40 + 0.01) < 1, so it bounds nothing.
  function problemAt(gemBudget: number, firstCost = 1): PlanProblem {
    return {
      options: [priced(makeOpt(1, 10, [['B', 1]]), firstCost), priced(makeOpt(1, 10, [], [['A', 0.5]]), 1e38)],
      dag: craftDag(0.1),
      targets: ['A'],
      fuelCapacity: 1e6,
      timeCapacityPerSlot: 100,
      slots: 3,
      ownedStock: new Map(),
      gemBudget,
    };
  }

  it('leaves the row out and the MILP builds', () => {
    const model = buildModel(problemAt(1e40));
    expect(model.groups).toHaveLength(2);
    expect(gemCapIsSlack(model)).toBe(true);
    const milp = scaleLps(model, effectiveQs(model))(0);
    expect(milp.rowNames).not.toContain('gem');
  });

  it('keeps the row when the cap can bind', () => {
    // Each group fits the 2e39 budget alone (30 at 5e37, 20 at 1e38), but not both at their caps.
    const model = buildModel(problemAt(2e39, 5e37));
    expect(model.groups.map(g => g.cap).sort()).toEqual([20, 30]);
    expect(gemCapIsSlack(model)).toBe(false);
  });

  it('solves to a plan that launches', async () => {
    const solve = await loadHighs();
    const result = solveWith(problemAt(1e40), solve);
    expect(result.allocation.some(n => n > 0)).toBe(true);
  });
});

describe('the fallback runs when the empty plan scores on owned inventory alone', () => {
  it('launches when a single-group plan beats the inventory baseline', async () => {
    // One owned B crafts A at 10%, so the empty plan scores log(0.1), a finite value. Legendary yields of
    // 1 and 1e-30 in one score row throw RowRangeError, so the OA search offers nothing.
    const solve = await loadHighs();
    const problem: PlanProblem = {
      options: [makeOpt(1, 2, [], [['A', 1]]), makeOpt(1, 1, [], [['A', 1e-30]])],
      dag: craftDag(0.1),
      targets: ['A'],
      fuelCapacity: 100,
      timeCapacityPerSlot: 10,
      slots: 3,
      ownedStock: new Map([['B', 1]]),
    };
    const result = solveWith(problem, solve);
    expect(result.allocation[0]).toBeGreaterThan(0);
  });
});
