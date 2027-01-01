import { useFuelTankStore } from '@/stores/fuelTank';
import { useInitialStateStore } from '@/stores/initialState';
import { usePlanStore } from '@/stores/plan';
import { useTruthEggsStore } from '@/stores/truthEggs';
import { VIRTUE_EGGS } from '@/types';
import type { PlanEnd } from '@/lib/planEnd';

/**
 * Makes the open plan start where another one ends. Epic research, colleggtibles, artifacts and the
 * permit stay as they are. The caller recomputes the initial snapshot afterwards.
 */
export function startFromPlanEnd(end: PlanEnd): void {
  const initialStateStore = useInitialStateStore();
  const planStore = usePlanStore();
  const fuelTankStore = useFuelTankStore();
  const truthEggsStore = useTruthEggsStore();

  planStore.setAscensionStart(end.endTime);

  for (const egg of VIRTUE_EGGS) {
    initialStateStore.setInitialEggsDelivered(egg, end.eggsDelivered[egg]);
    initialStateStore.setInitialTeEarned(egg, end.teEarned[egg]);
    initialStateStore.setInitialTePending(egg, 0);
    initialStateStore.setInitialFuelAmount(egg, end.fuelAmounts[egg]);
    truthEggsStore.setEggsDelivered(egg, end.eggsDelivered[egg]);
    truthEggsStore.setTEEarned(egg, end.teEarned[egg]);
    fuelTankStore.setFuelAmount(egg, end.fuelAmounts[egg]);
  }
  initialStateStore.initialTankLevel = end.tankLevel;
  fuelTankStore.setTankLevel(end.tankLevel);

  initialStateStore.setSoulEggs(end.soulEggs);
  planStore.setInitialState(end.shiftCount, truthEggsStore.totalTE);
}
