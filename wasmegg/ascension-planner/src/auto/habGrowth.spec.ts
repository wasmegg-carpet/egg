import { describe, expect, test } from 'vitest';
import { startStateAt } from '@/buildTable/cell';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { getThresholdForTE } from '@/lib/truthEggs';
import type { VirtueEgg } from '@/types';
import { autoSnapshot, eggsOver, habGrowthFor, secondsForEggs, type DeliveryRamp } from './habGrowth';
import { solveTEDistributionForDeadline } from './shifts/te-wait';
import { computeTEEarned, timeToEarnTE } from './te-thresholds';

/** Fills in 1,000 s, delivering 100 eggs/s once full. */
const ramp: DeliveryRamp = { population: 0, chickensPerSecond: 1, eggsPerChickenPerSecond: 0.1, habCapacity: 1000 };

describe('hab growth', () => {
  test('applies below 100 TE only', () => {
    expect(habGrowthFor(99)).toEqual({ te: 99 });
    expect(habGrowthFor(100)).toBeUndefined();
  });

  test('a wait on empty habs costs half the fill time on top of the full-rate wait', () => {
    expect(secondsForEggs(1_000_000, 100, ramp)).toBeCloseTo(10_000 + 500, 6);
    expect(eggsOver(10_500, 100, ramp)).toBeCloseTo(1_000_000, 3);
    expect(secondsForEggs(1_000_000, 100)).toBe(10_000);
    // Never reaching full habs: 0.05 t² eggs.
    expect(eggsOver(100, 100, ramp)).toBeCloseTo(500, 6);
  });

  test('the hatchery runs at the TE the ascension started with', () => {
    const state = { ...startStateAt(maxedBaseState(), 50), population: 1 };
    const context = { ...maxedContext(), habGrowth: { te: 50 } };
    const before = autoSnapshot(state, context);
    const after = autoSnapshot({ ...state, te: 70 }, context);
    expect(before.population).toBe(1);
    expect(after.offlineIHR).toBe(before.offlineIHR);
    expect(after.te).toBe(70);
    expect(autoSnapshot(state, maxedContext()).population).toBe(before.habCapacity);
  });

  test('a deadline is split with each egg paying for its own hab fill, and used up exactly', () => {
    const eggs = Object.fromEntries(
      (['curiosity', 'integrity', 'resilience', 'humility', 'kindness'] as VirtueEgg[]).map(e => [
        e,
        getThresholdForTE(10),
      ])
    ) as Record<VirtueEgg, number>;
    const start = Object.fromEntries(Object.keys(eggs).map(e => [e, 10])) as Record<VirtueEgg, number>;
    const elr = 5e11;
    // 18 hours to fill.
    const slow: DeliveryRamp = {
      population: 1,
      chickensPerSecond: 1e10 / 64800,
      eggsPerChickenPerSecond: 50,
      habCapacity: 1e10,
    };
    const budget = 10 * 86400;
    const flat = solveTEDistributionForDeadline(start, eggs, elr, budget);
    const grown = solveTEDistributionForDeadline(start, eggs, elr, budget, [], () => slow);
    const total = (t: Record<VirtueEgg, number>) => Object.values(t).reduce((a, b) => a + b, 0);
    expect(total(grown.targets)).toBeLessThan(total(flat.targets));

    let used = 0;
    for (const egg of Object.keys(eggs) as VirtueEgg[]) {
      if (grown.partial?.egg === egg) used += secondsForEggs(grown.partial.eggsDelivered - eggs[egg], elr, slow);
      else used += timeToEarnTE(eggs[egg], elr, grown.targets[egg] - 10, slow);
    }
    expect(used).toBeCloseTo(budget, 1);
  });

  test('time to earn TE and TE earned in that time agree', () => {
    const from = getThresholdForTE(10);
    const seconds = timeToEarnTE(from, 1e13, 3, {
      ...ramp,
      chickensPerSecond: 1e5,
      eggsPerChickenPerSecond: 1e3,
      habCapacity: 1e10,
    });
    expect(
      computeTEEarned(from, 1e13, seconds, {
        ...ramp,
        chickensPerSecond: 1e5,
        eggsPerChickenPerSecond: 1e3,
        habCapacity: 1e10,
      }).teEarned
    ).toBe(3);
  });
});
