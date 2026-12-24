import type { EngineState, SimulationContext, ShiftResult } from '../types';
import { autoSnapshot, earnedOver, populationAfter, rampFor } from '@/auto/habGrowth';
import { applyAction } from '../../engine/apply';
import { createSimAction } from '@/types/actions/meta';
import { computeRealisticELR } from 'lib/planners/calculations/realisticELR';
import { calculateArtifactModifiers } from '@/lib/artifacts';
import { countTEThresholdsPassed } from '@/lib/truthEggs';
import { computeTEEarned, timeToEarnTE } from '../te-thresholds';
import { holdThenShiftIfNeeded } from './helpers/availability';
import { runMaxVehiclesPlan } from './helpers/vehicles';
import type { VirtueEgg } from '@/types';

/**
 * K3 Shift Strategy:
 * 1. Shift to Kindness (or stay on `egg` — see below).
 * 2. Buy any remaining vehicles/trains unlocked by C3.
 * 3. Compute peak ELR.
 * 4. Wait until buildPhaseEnd.
 *
 * @param maxWaitSeconds - Hard ceiling on step 4's own wait duration (see `runTEWaitShift`'s doc
 *   comment for the general mechanism). Defaults to unbounded, so every pre-existing caller is
 *   unaffected. Callers passing a finite value MUST ensure `buildPhaseEnd` itself is reachable
 *   within it (i.e. `buildPhaseEnd - startTime <= maxWaitSeconds`, roughly) — this clamp protects
 *   the deadline from being overrun by extra *TE-target-driven* waiting on top of the mandatory
 *   build-phase-end wait, but it does NOT know `buildPhaseEnd` is mandatory and would truncate that
 *   base wait too if the caller got the two out of sync (`runC3Variants`' own filtering, done before
 *   any variant reaches this shift, is what's expected to guarantee this).
 * @param egg - The egg to wait on. Normally Kindness; `runAscension` passes Humility when H1 already
 *   reaches the peak delivery rate (nothing left for K3 to buy), so H1 does this wait itself without
 *   shifting.
 */
export function runK3(
  startState: EngineState,
  context: SimulationContext,
  buildPhaseEnd: number = 0,
  targetTEForEgg?: number,
  maxWaitSeconds: number = Infinity,
  egg: VirtueEgg = 'kindness'
): ShiftResult {
  // 1. Shift to the wait egg (if not already on it), held for the schedule first: K3 buys too.
  const shifted = holdThenShiftIfNeeded(startState, context, egg);

  // 2. Buy any remaining vehicles/trains (unbounded, same as this shift's previous behavior)
  const vehiclePlan = runMaxVehiclesPlan(shifted.state, context, Infinity);

  let currentState = vehiclePlan.endState;
  let elapsedSeconds = shifted.elapsedSeconds + vehiclePlan.elapsedSeconds;
  const actions = [...shifted.actions, ...vehiclePlan.actions];

  const getAbsTime = () =>
    context.ascensionStartTime + ((startState.lastStepTime || 0) - context.planStartOffset) + elapsedSeconds;

  // 3. Compute peak ELR
  const artMods = calculateArtifactModifiers(currentState.artifactLoadout);
  const elrResult = computeRealisticELR(
    currentState.researchLevels,
    artMods,
    context.epicResearchLevels,
    context.colleggtibleModifiers
  );

  const peakELR = elrResult.effectiveRate;
  currentState.maxELR = peakELR;

  // Attach peakELR to the shift action (the first action) so the UI summary can find it easily.
  // Without a shift (H1 doing this wait), the caller attaches it to H1's own shift action.
  if (actions.length > 0 && actions[0].type === 'shift') {
    actions[0].payload.peakELR = peakELR;
  }

  // 4. Wait
  const ramp = rampFor(currentState, context);
  const absTimeAfterPurchases = getAbsTime();
  let waitDuration = Math.max(0, buildPhaseEnd - absTimeAfterPurchases);

  if (targetTEForEgg !== undefined) {
    const currentEggsDelivered = currentState.eggsDelivered[egg] || 0;
    const currentTE = countTEThresholdsPassed(currentEggsDelivered);
    const neededTE = Math.max(0, targetTEForEgg - currentTE);

    if (neededTE > 0) {
      const teWaitTime = timeToEarnTE(currentEggsDelivered, peakELR, neededTE, ramp);
      // We wait until buildPhaseEnd (C3's last purchase, so usually already past) but extend it if
      // more TE is needed.
      waitDuration = Math.max(waitDuration, teWaitTime);
    }
  }

  // See this function's doc comment: callers passing a finite `maxWaitSeconds` are expected to have
  // already guaranteed `buildPhaseEnd` fits inside it, so this clamp only ever trims the
  // TE-target-driven extension above, never the mandatory build-phase wait itself.
  // With hab growth the purchases above can take a while, so their time comes off it too.
  waitDuration = Math.min(waitDuration, context.habGrowth ? Math.max(0, maxWaitSeconds - elapsedSeconds) : maxWaitSeconds);

  if (waitDuration > 0) {
    const currentEggsDelivered = currentState.eggsDelivered[egg] || 0;
    const currentTE = countTEThresholdsPassed(currentEggsDelivered);

    const teResult = computeTEEarned(currentEggsDelivered, peakELR, waitDuration, ramp);

    const waitAction = createSimAction('wait_for_te', {
      egg,
      targetTE: currentTE + teResult.teEarned,
      teGained: teResult.teEarned,
      eggsToLay: teResult.finalEggsDelivered - currentEggsDelivered,
      timeSeconds: waitDuration,
      startEggsDelivered: currentEggsDelivered,
      startTE: currentTE,
    });

    currentState = applyAction(currentState, waitAction);

    const snap = autoSnapshot(currentState, context);
    const earned = earnedOver(snap, waitDuration, context);
    currentState.bankValue += earned;
    currentState.population = populationAfter(currentState, snap, waitDuration, context);

    currentState.eggsDelivered = { ...currentState.eggsDelivered, [egg]: teResult.finalEggsDelivered };
    currentState.teEarned = {
      ...currentState.teEarned,
      [egg]: (currentState.teEarned[egg] || 0) + teResult.teEarned,
    };
    currentState.te = Object.values(currentState.teEarned).reduce((a, b) => (a as number) + (b as number), 0);

    // Decoration
    const finalSnap = autoSnapshot(currentState, context);
    waitAction.endState = finalSnap;
    waitAction.totalTimeSeconds = waitDuration;
    waitAction.bankDelta = earned;

    actions.push(waitAction);
    elapsedSeconds += waitDuration;
  }

  return {
    actions,
    elapsedSeconds,
    endState: currentState,
  };
}
