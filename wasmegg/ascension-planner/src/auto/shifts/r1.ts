import type { EngineState, SimulationContext, ShiftResult } from '../types';
import { holdThenShiftIfNeeded, wallBudget } from './helpers/availability';
import { runSiloBudgetPlan } from './helpers/silos';

/**
 * R1 Shift Strategy:
 * 1. Shift to Resilience.
 * 2. Buy as many silos as possible within 1 hour.
 */
export function runR1(startState: EngineState, context: SimulationContext, timeLimit: number = 3600): ShiftResult {
  const { state, actions: shiftActions, elapsedSeconds: heldSeconds } = holdThenShiftIfNeeded(startState, context, 'resilience');
  const budget = wallBudget(state, context, timeLimit);
  const plan = runSiloBudgetPlan(state, context, budget, budget);

  return {
    actions: [...shiftActions, ...plan.actions],
    elapsedSeconds: heldSeconds + plan.elapsedSeconds,
    endState: plan.endState,
  };
}
