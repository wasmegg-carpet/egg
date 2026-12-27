import type { Action } from '@/types/actions/meta';
import { createSimAction } from '@/types/actions/meta';
import type { EngineState, SimulationContext, ShiftResult } from '../../types';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { applyAction } from '../../../engine/apply';
import { advanceTimeFlat } from './advanceTime';
import { absTimeOf, holdBuildPhase, landingDelay, plannedWait } from './availability';
import { planSilosWithinBudget } from 'lib/planners/calculations/siloPurchasePlan';

/**
 * `planSilosWithinBudget` plans against a snapshot up front (growth-aware, via `getTimeToSave`);
 * this executes that plan step-by-step against a mutable `EngineState` using the flat-rate
 * `advanceTimeFlat`. See siloPurchasePlan.ts's note on flat-rate vs. growth-aware waits — this is
 * only correct once population has already reached hab capacity (TE >= 100 regime).
 */
export function runSiloBudgetPlan(
  startState: EngineState,
  context: SimulationContext,
  budgetSeconds: number,
  timeLimit: number
): ShiftResult {
  let currentState: EngineState = { ...startState };
  let elapsedSeconds = 0;
  const actions: Action[] = [];

  const startSnapshot = computeSnapshot(currentState, context, { skipGrowth: true });
  const plan = planSilosWithinBudget(startSnapshot, currentState.siloCount, budgetSeconds);

  // Availability (see ./availability.ts): a step that would land in blocked time is held to the next
  // available moment, and once anything is held, waits are worked out from the real bank. All no-ops
  // without a schedule.
  let anyHeld = false;
  for (const step of plan.steps) {
    const wait = plannedWait(currentState, context, step.cost, step.waitSeconds, anyHeld);
    const landing = landingDelay(context, absTimeOf(currentState, context), wait);
    if (elapsedSeconds + landing > timeLimit) break;

    const advanced = advanceTimeFlat(currentState, actions, elapsedSeconds, context, wait);
    currentState = advanced.currentState;
    elapsedSeconds = advanced.elapsedSeconds;
    if (landing > wait) {
      const held = holdBuildPhase(currentState, actions, elapsedSeconds, context, 'build');
      currentState = held.currentState;
      elapsedSeconds = held.elapsedSeconds;
      anyHeld = true;
    }

    const action = createSimAction('buy_silo', { fromCount: step.fromCount, toCount: step.toCount }, step.cost);
    currentState = applyAction(currentState, action);

    const finalSnap = computeSnapshot(currentState, context, { skipGrowth: true });
    action.endState = finalSnap;
    action.totalTimeSeconds = 0;
    action.bankDelta = -step.cost;

    actions.push(action);
  }

  return {
    actions,
    elapsedSeconds,
    endState: currentState,
  };
}
