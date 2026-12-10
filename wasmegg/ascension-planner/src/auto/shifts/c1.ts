import type { Action } from '@/types/actions/meta';
import { createSimAction } from '@/types/actions/meta';
import type { EngineState, SimulationContext, ShiftResult } from '../types';
import { holdBuildPhase, wallBudget } from './helpers/availability';
import { isTierUnlocked, getTiers, getResearchById } from '../../calculations/commonResearch';
import { rankResearchByROI, buyWhilePassingCheck } from 'lib/planners/calculations/researchRanking';
import {
  runBuyResearchLevelByLevel,
  runTierUnlockMilestone,
  runSmartBuyForSeconds,
  createMilestoneShiftHelpers,
} from './helpers/milestones';
import { applyDecoratedAction } from './helpers/actionHelpers';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { isResearchSaleActive, getNextSaleEnd } from 'lib/planners/events';
import { getOptimalEarningsSet, activeSlots } from '@/lib/artifacts';
import { socketEarningsStones } from '../loadout/resolve';
import { asResearchInstructions, type ResearchStart } from './helpers/researchInstructions';

const FLEET_RESEARCH_IDS = [
  'vehicle_reliablity',
  'excoskeletons',
  'traffic_management',
  'egg_loading_bots',
  'autonomous_vehicles',
];
const GRAVITON_COUPLING_ID = 'micro_coupling';
// `ShiftSavingOptions.c1MaxFleet`'s budget for fleet research: effectively none.
const MAX_FLEET_BUDGET_SECONDS = 30 * 24 * 3600;

/**
 * C1 Shift Strategy:
 * 1. Climb tier-by-tier up to the highest tier any fleet_size research needs (currently Tier 10,
 *    for autonomous_vehicles), running a 3-second smart-buy sweep before each tier-unlock attempt.
 *    This is what catches a big/expensive earnings research a tier unlock exposes as soon as it's
 *    available, rather than leaving it stranded until step 5's closing ROI sweep — which might
 *    never run at all if the time budget is spent by then. `unlockTierIfNeeded` no-ops for tiers
 *    already unlocked, so this is safe to run unconditionally even mid-ascension.
 * 2. One more smart-buy sweep once every fleet_size tier is unlocked.
 * 3. Buy each of FLEET_RESEARCH_IDS to max, one level at a time (`runBuyResearchLevelByLevel`),
 *    strictly in order — no sweep interleaved here, since step 1 already swept every tier crossing
 *    below this point and nothing new unlocks mid-loop. Each level is only bought if its ENTIRE
 *    purchase chain fits within the remaining time budget — never a partial down payment toward a
 *    level that won't finish before the shift ends.
 * 4. If every fleet_size research got maxed, try to unlock Tier 12 and buy Graviton Coupling
 *    (micro_coupling — also fleet_size, just gated behind the most expensive tier), same
 *    level-by-level, finish-or-don't-start rule as step 3. A single level counts as success; if the
 *    attempt buys zero levels, it's rolled back in full (state/time/actions all restored to their
 *    pre-attempt checkpoint) so the time it would've burned goes to step 5 instead.
 * 5. Spend whatever time remains buying research in ROI order, skipping any that can't be saved up
 *    for in the time left.
 *
 * With `context.researchInstructions`, steps 1-5 only decide what to buy: those purchases are then
 * replayed as instructions a player can follow (helpers/researchInstructions.ts), which takes
 * longer than the time limit says.
 */
export function runC1(
  startState: EngineState,
  context: SimulationContext,
  timeLimit: number = 1800,
  peakELR: number = 0,
  equipEarningsSet: boolean = true
): ShiftResult {
  let currentState: EngineState = { ...startState, maxELR: peakELR };
  let elapsedSeconds = 0;
  const actions: Action[] = [];

  // Availability (helpers/availability.ts): C1 starts building at once, so it waits for an available
  // moment first, and its time limit counts available time only. Both no-ops without a schedule.
  if (context.availability) {
    const held = holdBuildPhase(currentState, actions, elapsedSeconds, context, 'build');
    currentState = held.currentState;
    elapsedSeconds = held.elapsedSeconds;
    timeLimit = elapsedSeconds + wallBudget(currentState, context, timeLimit);
  }

  // C1-C3 is the earnings-farming phase of an ascension — H1 is the only shift that should ever
  // switch to ELR gear (see h1.ts). C1 runs at the start of EVERY ascension in a chain, including
  // chain continuations (`deriveNextStartState` copies artifact sets from the chain's original
  // `baseBackupState`, not from the previous ascension's H1-ended state), so an inherited
  // `activeArtifactSet` is never trustworthy here. Equip earnings unconditionally — not only when
  // it differs from the current state — so every generated plan makes the expected starting
  // loadout explicit in its action list (and visible in the shift summary, see ShiftSummary.vue's
  // `equip_artifact_set` handling) instead of silently relying on whatever was already equipped.
  // Repeat C1 rounds within one ascension's opening (see `runC1K1I1Segment`) pass
  // `equipEarningsSet = false`, since the first round already equipped it and nothing since has
  // switched gear.
  // With loadout inputs (the auto planner's artifact/stone form or a per-ascension override), the
  // input earnings set always wins over whatever set the start state carries, socketed from the
  // input stone pool.
  if (equipEarningsSet) {
    let earningsSet = currentState.artifactSets.earnings;
    let needsUpdate = !earningsSet;
    if (context.shiftSaving?.earningsSetOverride) {
      earningsSet = context.shiftSaving.earningsSetOverride;
      needsUpdate = true;
    } else if (context.loadoutInputs) {
      earningsSet = socketEarningsStones(context.loadoutInputs.earnings, context.loadoutInputs.stones);
      needsUpdate = true;
    } else if (needsUpdate && context.rawBackup) {
      earningsSet = getOptimalEarningsSet(context.rawBackup, currentState.proPermit !== false);
    }
    // Standard permit: the plan's earnings set holds only the 2 artifacts that can be active.
    if (earningsSet && currentState.proPermit === false && earningsSet.slice(2).some(slot => slot.artifactId)) {
      earningsSet = activeSlots(earningsSet, false);
      needsUpdate = true;
    }
    if (earningsSet) {
      if (needsUpdate) {
        const updated = applyDecoratedAction(
          currentState,
          context,
          createSimAction('update_artifact_set', { setName: 'earnings', newLoadout: earningsSet })
        );
        currentState = updated.state;
        actions.push(updated.action);
      }
      const equipped = applyDecoratedAction(
        currentState,
        context,
        createSimAction('equip_artifact_set', { setName: 'earnings' })
      );
      currentState = equipped.state;
      actions.push(equipped.action);
    }
  }

  // Where the research starts: what `context.researchInstructions` replays from.
  const researchStart: ResearchStart = { state: currentState, elapsedSeconds, actionsLength: actions.length };

  const remainingBudget = () => timeLimit - elapsedSeconds;
  // Steps 1-3 (fleet research): uncapped on a shift-saving build path (`ShiftSavingOptions.c1MaxFleet`),
  // which has no C2 to finish them. Graviton coupling (step 4) keeps the usual budget: on an early
  // farm its upper levels take days, and C3/K3 buy them far faster.
  let inFleetPhase = !!context.shiftSaving?.c1MaxFleet;
  const fleetBudget = () => (inFleetPhase ? MAX_FLEET_BUDGET_SECONDS : remainingBudget());

  // --- Helper: merge a milestone-helper's ShiftResult into this shift's running state ---
  const mergeMilestone = (result: ShiftResult) => {
    currentState = result.endState;
    elapsedSeconds += result.elapsedSeconds;
    actions.push(...result.actions);
  };

  const unlockTierIfNeeded = (tier: number) => {
    if (isTierUnlocked(currentState.researchLevels, tier)) return;
    mergeMilestone(runTierUnlockMilestone(currentState, context, tier, fleetBudget()));
  };

  // One level at a time, each level only if its ENTIRE purchase chain fits within the remaining
  // time budget — see `runBuyResearchLevelByLevel`'s own comment for why. Shared with C2's identical
  // graviton-coupling need.
  const buyResearchToMax = (researchId: string) => {
    mergeMilestone(runBuyResearchLevelByLevel(currentState, context, researchId, fleetBudget()));
  };

  const smartBuySweep = () => {
    mergeMilestone(runSmartBuyForSeconds(currentState, context, 3, fleetBudget()));
  };

  // 1-2. Climb tier-by-tier (with a quick-buy sweep before each unlock attempt) up to the highest
  // tier any fleet_size research needs, then one final sweep once it's reached.
  const fleetTier = FLEET_RESEARCH_IDS.reduce((maxTier, id) => {
    const research = getResearchById(id);
    return research ? Math.max(maxTier, research.tier) : maxTier;
  }, 1);

  for (const tier of getTiers().filter(t => t > 1 && t <= fleetTier)) {
    if (fleetBudget() <= 0) break;
    smartBuySweep();
    if (fleetBudget() <= 0) break;
    unlockTierIfNeeded(tier);
  }
  smartBuySweep();

  // 3. Buy each fleet_size research to max, strictly in FLEET_RESEARCH_IDS order.
  for (const id of FLEET_RESEARCH_IDS) {
    if (fleetBudget() <= 0) break;
    buyResearchToMax(id);
  }

  // 4. Graviton coupling, only once every fleet research is maxed.
  inFleetPhase = false;
  const allFleetMaxed = FLEET_RESEARCH_IDS.every(id => {
    const research = getResearchById(id);
    return !research || (currentState.researchLevels[id] || 0) >= research.levels;
  });

  if (allFleetMaxed) {
    const gravitonResearch = getResearchById(GRAVITON_COUPLING_ID);
    if (gravitonResearch) {
      // Checkpoint so a failed attempt (zero levels bought) can be discarded in full, leaving the
      // time it would've burned for step 5 instead.
      const checkpointState = currentState;
      const checkpointElapsedSeconds = elapsedSeconds;
      const checkpointActionsLength = actions.length;
      const gravitonLevelBefore = currentState.researchLevels[GRAVITON_COUPLING_ID] || 0;

      unlockTierIfNeeded(gravitonResearch.tier);
      if (isTierUnlocked(currentState.researchLevels, gravitonResearch.tier)) {
        buyResearchToMax(GRAVITON_COUPLING_ID);
      }

      const gravitonLevelAfter = currentState.researchLevels[GRAVITON_COUPLING_ID] || 0;
      if (gravitonLevelAfter <= gravitonLevelBefore) {
        currentState = checkpointState;
        elapsedSeconds = checkpointElapsedSeconds;
        actions.length = checkpointActionsLength;
      }
    }
  }

  // 5. Spend whatever time remains buying research in ROI order, re-ranking after each purchase
  // since buying one thing changes the ROI math for everything else. A research that can't be saved up
  // for within the time left is skipped for the next-best one; the sweep stops once nothing worth
  // buying fits. Deliberately buys
  // in plain ROI order with no sale-warning/deadline filter — unlike the sale-aware plans C3 uses
  // (`simulateSaleAwareBuy`/`simulateSaleEndsBuy`), which target a specific sale boundary, this sweep
  // just wants the best ROI use of whatever time is left. Only the ranking/check callback below is
  // C1-specific — the purchase mechanics themselves come from `createMilestoneShiftHelpers`, the same
  // factory `runBuyResearchLevelByLevel`/`runTierUnlockMilestone`/`runSmartBuyForSeconds` build on
  // above, rather than a local reimplementation.
  const roiSweepBudget = Math.max(0, remainingBudget());
  const roiHelpers = createMilestoneShiftHelpers(currentState, context);

  buyWhilePassingCheck(
    () => {
      const state = roiHelpers.getState();
      const snapshot = computeSnapshot(state, context, { skipGrowth: true });
      const absTime = roiHelpers.getAbsTime();
      const isSale = isResearchSaleActive(absTime);
      const ranked = rankResearchByROI(
        state.researchLevels,
        snapshot,
        context,
        roiHelpers.getModifiers(),
        isSale,
        absTime,
        getNextSaleEnd(absTime),
        'immediate',
        false
      );
      // The best-ranked research whose purchase fits the time left. A top pick that can't be saved
      // up for in time (a big one-off such as multi_layering) is passed over for the next one,
      // rather than ending the sweep with most of the shift unspent. Research with no earnings
      // benefit (non-finite ROI) is never bought here.
      for (const item of ranked) {
        if (!item.canBuy || !Number.isFinite(item.totalRoiSeconds)) continue;
        if (roiHelpers.buyResearch(item.research.id, roiSweepBudget)) return { researchId: item.research.id };
      }
      return undefined;
    },
    // The candidate step above already made the purchase.
    () => true
  );

  mergeMilestone({
    actions: roiHelpers.getActions(),
    elapsedSeconds: roiHelpers.getElapsedSeconds(),
    endState: roiHelpers.getState(),
  });

  return asResearchInstructions(context, researchStart, { actions, elapsedSeconds, endState: currentState });
}
