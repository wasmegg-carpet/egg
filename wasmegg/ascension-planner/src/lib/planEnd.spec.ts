// The actions store reads localStorage as it is constructed, and the test environment is node.
const noopStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
(globalThis as { localStorage?: Storage }).localStorage ??= noopStorage as unknown as Storage;

import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { createBaseEngineState, getSimulationContext } from 'lib/planners/engine/adapter';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { startFromPlanEnd } from '@/lib/modes';
import { readPlanEnd } from '@/lib/planEnd';
import { eggsForTE, formatTEWithProgress, getThresholdForTE, teWithProgress } from '@/lib/truthEggs';
import { useInitialStateStore } from '@/stores/initialState';
import { usePlanStore } from '@/stores/plan';
import { useTruthEggsStore } from '@/stores/truthEggs';
import { createEmptySnapshot } from '@/types';

const START = Date.UTC(2027, 0, 4, 18, 0) / 1000;
const DURATION = 3 * 86400 + 37.0000001;
const delivered = { curiosity: eggsForTE(20.5), integrity: 6e7, humility: 0, resilience: 1e7, kindness: 5e7 };
const fuel = { curiosity: 1e12, integrity: 2e12, humility: 3e12, resilience: 0, kindness: 5 };

function savedPlan() {
  return {
    virtueState: { ascensionDate: '2027-01-04', ascensionTime: '12:00', ascensionTimezone: 'America/Chicago' },
    actions: [
      { type: 'start_ascension', endState: { ...createEmptySnapshot(), lastStepTime: START } },
      {
        type: 'wait_for_te',
        endState: {
          ...createEmptySnapshot(),
          lastStepTime: START + DURATION,
          eggsDelivered: delivered,
          teEarned: { curiosity: 18, integrity: 1, humility: 0, resilience: 0, kindness: 0 },
          tankLevel: 5,
          fuelTankAmounts: fuel,
          soulEggs: 4e20,
          shiftCount: 42,
        },
      },
    ],
  };
}

describe('readPlanEnd', () => {
  it('reads the end to the second and claims pending TE', () => {
    expect(readPlanEnd(savedPlan())).toEqual({
      endTime: START + 3 * 86400 + 37,
      eggsDelivered: delivered,
      teEarned: { curiosity: 20, integrity: 1, humility: 0, resilience: 0, kindness: 1 },
      tankLevel: 5,
      fuelAmounts: fuel,
      soulEggs: 4e20,
      shiftCount: 42,
    });
  });

  it('is null for a plan saved without results or a start date', () => {
    expect(readPlanEnd({ actions: [{ type: 'start_ascension' }] })).toBeNull();
    expect(readPlanEnd({ ...savedPlan(), virtueState: undefined })).toBeNull();
    expect(readPlanEnd(undefined)).toBeNull();
  });

  it('is null for a plan that ends past any real date', () => {
    const plan = savedPlan();
    plan.actions[1].endState.lastStepTime = START + 1e15;
    expect(readPlanEnd(plan)).toBeNull();
  });
});

describe('startFromPlanEnd', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('starts the simulation from exactly what the plan left', () => {
    const initial = useInitialStateStore();
    initial.setInitialTePending('curiosity', 2);
    usePlanStore().setAscensionTimezone('Asia/Tokyo');

    startFromPlanEnd(readPlanEnd(savedPlan())!);

    expect(getSimulationContext().ascensionStartTime).toBe(START + 3 * 86400 + 37);
    expect(usePlanStore().ascensionTime).toBe('03:00:37');
    expect(initial.initialTePending.curiosity).toBe(0);

    const snapshot = computeSnapshot(createBaseEngineState(null), getSimulationContext());
    expect(snapshot).toMatchObject({
      te: 22,
      eggsDelivered: delivered,
      tankLevel: 5,
      fuelTankAmounts: fuel,
      soulEggs: 4e20,
      shiftCount: 42,
      bankValue: 0,
    });
  });
});

describe('TE with a fraction', () => {
  it('round-trips through eggs delivered', () => {
    for (const te of [0.5, 1.25, 52.37, 97.99]) {
      expect(teWithProgress(eggsForTE(te), Math.floor(te))).toBeCloseTo(te, 9);
      expect(formatTEWithProgress(eggsForTE(te), Math.floor(te))).toBe(String(te));
    }
    expect(eggsForTE(98)).toBe(getThresholdForTE(98));
  });

  it('stays whole at a threshold, with TE pending, and at 98', () => {
    expect(formatTEWithProgress(getThresholdForTE(53), 53)).toBe('53');
    expect(formatTEWithProgress(getThresholdForTE(53) * (1 - 1e-12), 52)).toBe('52.99');
    expect(formatTEWithProgress(getThresholdForTE(53), 50)).toBe('50');
    expect(formatTEWithProgress(1e20, 98)).toBe('98');
  });

  it('counts only the whole part as earned', () => {
    setActivePinia(createPinia());
    const store = useTruthEggsStore();
    store.setTEEarnedWithSync('humility', 52.37);
    expect(store.teEarned.humility).toBe(52);
    expect(store.eggsDelivered.humility).toBe(eggsForTE(52.37));
  });
});
