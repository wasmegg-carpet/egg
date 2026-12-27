import { describe, expect, it, vi } from 'vitest';
import { optimizeFull } from 'lib/mission-optimizer/optimizer-core';
import { loadHighs } from 'lib/mission-optimizer/solver/highs';
import { DEFAULT_TUNING, solveWith } from 'lib/mission-optimizer/solver/solve';
import { makeNode, makeOpt } from '../unit/spec-helpers';

const LEAF = 'lunar-totem-1';

function leafProblem() {
  const dag = new Map([[LEAF, makeNode(LEAF, true, [], 0.05)]]);
  const options = [makeOpt(10, 1000, [[LEAF, 100]], [[LEAF, 0.001]])];
  return { dag, options };
}

describe('SOL-05 / SOL-20(a): leaf target with pCraft > 0', () => {
  it('SOL-05: printed probability equals the drop-only probability', async () => {
    const { dag, options } = leafProblem();
    const sol = await optimizeFull({
      options,
      recipeDag: dag,
      desiredArtifactNodeIds: [LEAF],
      fuelCapacity: 1000,
      timeCapacityPerSlot: 10000,
      maximumCost: undefined,
      ownedStock: new Map(),
    });
    const launches = sol.choiceHistory.reduce((s, c) => s + c.numShipsLaunched, 0);
    expect(launches).toBeGreaterThan(0);
    const lambda = 0.001 * launches;
    const dropOnly = -Math.expm1(-lambda);
    expect(sol.bestProbability).toBeCloseTo(dropOnly, 6);
    expect(sol.expectedCrafts).toBe(0);
  }, 60000);

  it('SOL-20(a): core joint equals the judge-reported joint', async () => {
    const { dag, options } = leafProblem();
    const sol = await optimizeFull({
      options,
      recipeDag: dag,
      desiredArtifactNodeIds: [LEAF],
      fuelCapacity: 1000,
      timeCapacityPerSlot: 10000,
      maximumCost: undefined,
      ownedStock: new Map(),
    });
    const solve = await loadHighs();
    const res = solveWith(
      {
        options,
        dag,
        targets: [LEAF],
        fuelCapacity: 1000,
        timeCapacityPerSlot: 10000,
        slots: 3,
        ownedStock: new Map(),
      },
      solve,
      DEFAULT_TUNING,
      { report: true }
    );
    expect(res.reported).toBeDefined();
    expect(Math.abs(sol.jointProbability - res.reported!.jointProbability)).toBeLessThan(1e-9);
  }, 60000);
});
