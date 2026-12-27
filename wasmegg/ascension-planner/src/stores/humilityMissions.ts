// Stages the mission optimizer's answer for a Humility visit into the plan.

import { ei } from 'lib';

import { defineStore } from 'pinia';
import { ref } from 'vue';

import { fuelDrift, resolveLaunches, type FuelDrift, type HumilityMissionsVisit } from '@/lib/humilityMissions';
import { fuelForLaunches } from 'lib/planners/rockets/launches';
import { stageHumilityVisit, type StageOptions } from '@/lib/humilityMissionsStage';
import { createBaseEngineState, getSimulationContext } from 'lib/planners/engine/adapter';
import { useActionsStore } from './actions';
import { useInitialStateStore } from './initialState';
import { computeSnapshot } from 'lib/planners/engine/compute';

export const useHumilityMissionsStore = defineStore('humilityMissions', () => {
  // Where this planner's fuel table disagrees with the optimizer's on the visit staged last.
  const drift = ref<FuelDrift[]>([]);

  function clear() {
    drift.value = [];
  }

  async function stage(visit: HumilityMissionsVisit, options: StageOptions = {}) {
    const actionsStore = useActionsStore();
    const base = createBaseEngineState(actionsStore._initialSnapshot);
    const context = getSimulationContext();
    const replacement = stageHumilityVisit(actionsStore.actions, visit, base, context, options);
    const initialEgg = replacement.initialEgg;
    const initialSnapshot = initialEgg
      ? {
          ...(actionsStore._initialSnapshot ?? computeSnapshot(base, context, { skipEpochConversion: true })),
          currentEgg: initialEgg,
        }
      : undefined;
    if (initialEgg) {
      const initialState = useInitialStateStore();
      if (initialState.currentFarmState) {
        initialState.currentFarmState = {
          ...initialState.currentFarmState,
          eggType: ei.Egg[initialEgg.toUpperCase() as keyof typeof ei.Egg],
        };
      }
    }
    actionsStore.replaceSimulatedActions(replacement.actions, initialSnapshot);
    drift.value = fuelDrift(visit, fuelForLaunches(resolveLaunches(visit)));
  }

  return { drift, clear, stage };
});
