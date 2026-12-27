// STA-08: an FTL Drive Upgrades level past the game's 60 used to give missions of zero or negative length, which max
// effort dropped and low effort kept, with a negative makespan.
import { describe, expect, it } from 'vitest';
import { perfectShipsConfig } from 'lib';
import { buildRecipeDag } from 'lib/mission-optimizer';
import { enumerateLaunchOptions } from 'lib/mission-optimizer/problem-inputs';
import { optimize } from '../unit/spec-helpers';

const dag = buildRecipeDag(['puzzle-cube-4'], 30);
const run = {
  desiredArtifactNodeIds: ['puzzle-cube-4'],
  includeNotEnoughData: false,
  fuelTankCapacity: 500e12,
  timeBudgetSeconds: 3 * 86400,
};

describe('STA-08 FTL >= 100', () => {
  for (const ftl of [100, 120]) {
    const cfg = { ...perfectShipsConfig, epicResearchFTLLevel: ftl };

    it(`FTL ${ftl}: no option has a non-positive raw duration`, () => {
      const options = enumerateLaunchOptions(cfg, dag, 0);
      const bad = options.filter(o => !(o.rawTime > 0));
      expect(bad).toHaveLength(0);
    });

    it(`FTL ${ftl}: the makespan is positive at low effort`, async () => {
      const sol = await optimize(run, cfg, dag, new Map(), { launchPeriodSeconds: 86400 });
      expect(sol.runningTimeSeconds).toBeGreaterThan(0);
    });

    it(`FTL ${ftl}: effort low and max choose from the same mission menu`, async () => {
      const low = await optimize(run, cfg, dag, new Map(), { launchPeriodSeconds: 86400 });
      const max = await optimize(run, cfg, dag, new Map(), { launchPeriodSeconds: 0 });
      const hasFtl = (s: typeof low) => s.choiceHistory.some(c => c.ship.isFTL);
      expect(hasFtl(max)).toBe(hasFtl(low));
    });
  }
});
