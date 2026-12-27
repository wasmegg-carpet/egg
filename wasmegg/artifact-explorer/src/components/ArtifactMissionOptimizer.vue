<template>
  <div class="lg:grid lg:grid-cols-[minmax(280px,340px)_1fr] lg:gap-6 space-y-6 lg:space-y-0">
    <div class="lg:sticky lg:top-4 self-start">
      <optimizer-sidebar
        :player-id="playerId"
        :wait-time-days="waitTimeDays"
        :time-budget-invalid="!timeBudgetValid"
        @submit-player-id="submitPlayerId"
        @update:wait-time-days="updateWaitTime"
      />
    </div>

    <div class="min-w-0 space-y-4">
      <div class="border border-gray-200 rounded-lg p-4">
        <h3 class="text-base font-semibold text-gray-700 mb-3">Best Ship Set</h3>
        <div class="relative">
          <div :class="dimSolution ? 'opacity-40 pointer-events-none transition-opacity' : ''">
            <p v-if="playerLoadError" role="alert" class="mb-3 text-sm text-red-600">{{ playerLoadError }}</p>
            <p v-if="noAnswerMessage && !computing" role="status" class="mb-3 text-sm text-amber-700">
              {{ noAnswerMessage }}
            </p>
            <optimizer-solution-card
              v-for="(view, i) in solutionViews"
              :key="'solution-' + i"
              :solution="view.solution"
              :max-wait-time-seconds="snapshot?.time ?? 0"
              :has-inventory="!!snapshot?.inventory"
              :golden-egg-balance="snapshot?.goldenEggs ?? null"
              :targets="view.targets"
              :plan-cost="view.planCost"
            />
            <p v-if="loadingPlayer" role="status" class="text-sm text-gray-500">Loading the player's save…</p>
            <p
              v-else-if="computing && solutionViews.length === 0"
              role="status"
              class="flex items-center gap-2 text-sm text-gray-500"
            >
              <svg class="animate-spin h-4 w-4 text-gray-400" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Computing the best ship set…
            </p>
            <p v-else-if="computeError" class="text-sm text-red-600">Could not compute a plan: {{ computeError }}</p>
            <p v-else-if="solutionViews.length === 0" class="text-sm text-gray-400">
              {{ inputsValid ? 'No ship set found for the current settings.' : invalidBudgetMessage }}
            </p>
          </div>
          <div v-if="dimSolution" role="status" class="absolute inset-0 flex items-start justify-center pt-8">
            <svg class="animate-spin h-8 w-8 text-gray-500" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <span class="sr-only">Computing the best ship set…</span>
          </div>
        </div>
      </div>

      <template v-for="target in inventoryTrees" :key="'inventory-' + target.nodeId">
        <div
          v-if="inventoryTrees.length > 1 && target.tree && playerInventory"
          class="flex items-center gap-1.5 text-sm font-medium text-gray-700 mb-1"
        >
          <img :src="target.iconUrl" class="h-4 w-4 flex-shrink-0" alt="" />
          <span>{{ target.name }}</span>
        </div>
        <optimizer-inventory-panel :tree="target.tree" :has-inventory="!!playerInventory" />
      </template>

      <slot />
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onUnmounted, PropType, ref, shallowRef, toRefs, watch } from 'vue';

import {
  formatDuration,
  getArtifactTierPropsFromId,
  getSavedPlayerID,
  iconURL,
  requestFirstContact,
  savePlayerID,
} from 'lib';

import {
  currentOptimizerArtifactIds,
  effectiveConfig,
  effectiveFuelByEggCapacity,
  effectiveFuelTankCapacity,
  effectiveTankLevel,
  effectiveGemBudget,
  effectiveCraftingBudget,
  costBudgetsValid,
  craftingCostInvalid,
  gemCostInvalid,
  effectivePreviousCraftsOverride,
  effectiveCraftingLevel,
  effectiveScheduleArgs,
  effectiveWaitTimeSeconds,
  missionFilters,
  playerGoldenEggs,
  playerInventory,
  scheduleInvalid,
  clearPlayerData,
  setPlayerData,
  setWaitTimeDays,
} from '@/store';
import { formatBudgetValue } from '@/store/budget-input';
import { EFFORT_LAUNCH_PERIOD_SECONDS, type EffortLevel } from 'lib/mission-optimizer/effort';
import { fuelingRateOfLevel } from 'lib/mission-optimizer/fueling';
import {
  buildRecipeDag,
  computeOwnedStock,
  computeInventoryTree,
  computeCraftUnitPrices,
  finalizeSolutions,
  solutionView,
  type OptimizerSolution,
} from '@/lib';
import { enumerateLaunchOptions } from 'lib/mission-optimizer/problem-inputs';
import {
  createOptimizerClient,
  type OptimizerClient,
  type OptimizerRequestInput,
} from 'lib/mission-optimizer/optimizer-client';
import OptimizerSidebar from './optimizer/OptimizerSidebar.vue';
import OptimizerInventoryPanel from './optimizer/OptimizerInventoryPanel.vue';
import OptimizerSolutionCard from 'ui/components/mission-optimizer/OptimizerSolutionCard.vue';

// Module-wide because the player data it guards is: a response is applied only if no newer request, from this mount
// or a later one, has been made since.
let latestPlayerRequest = 0;

export default defineComponent({
  components: { OptimizerSidebar, OptimizerInventoryPanel, OptimizerSolutionCard },
  props: {
    artifactIds: { type: Array as PropType<string[]>, required: true },
  },
  setup(props) {
    const { artifactIds } = toRefs(props);

    // Read from the store so the budget survives unmounts.
    const waitTimeDays = computed(() => missionFilters.value.waitTimeDays);
    const maxWaitTimeSeconds = effectiveWaitTimeSeconds;

    function updateWaitTime(value: string) {
      setWaitTimeDays(value);
    }

    const timeBudgetValid = computed(() => Number.isFinite(maxWaitTimeSeconds.value) && maxWaitTimeSeconds.value > 0);

    const playerId = ref(new URLSearchParams(window.location.search).get('playerId') || getSavedPlayerID() || '');
    // True while a save is being fetched. No solve starts meanwhile: one would run on whatever inputs the page
    // holds before the save arrives, and its answer would flash up before being replaced.
    const loadingPlayer = ref(false);
    const playerLoadError = ref('');
    // Never rejects: a failed fetch is reported on the page, and the page then solves on the manual settings, as it
    // would with no player id at all.
    async function loadPlayer(id: string): Promise<void> {
      const request = ++latestPlayerRequest;
      loadingPlayer.value = true;
      playerLoadError.value = '';
      try {
        const data = await requestFirstContact(id);
        if (request !== latestPlayerRequest) return;
        // What setPlayerData needs to replace the player's data; anything less is no save.
        if (!data.backup?.game || !data.backup.artifactsDb) throw new Error('no save was returned');
        setPlayerData(data.backup);
      } catch (err) {
        if (request !== latestPlayerRequest) return;
        // The previous player's data would otherwise be solved, and shown, under this player's id.
        clearPlayerData();
        const reason = err instanceof Error ? err.message : String(err);
        playerLoadError.value = `Could not load the save for ${id}: ${reason}. Planning with the manual settings instead.`;
      } finally {
        if (request === latestPlayerRequest) loadingPlayer.value = false;
      }
    }
    if (playerId.value) void loadPlayer(playerId.value);

    // let the settings UI show each target's prior craft count
    watch(
      artifactIds,
      v => {
        currentOptimizerArtifactIds.value = [...v];
      },
      { immediate: true }
    );
    onUnmounted(() => {
      currentOptimizerArtifactIds.value = [];
    });

    const submitPlayerId = async (id: string) => {
      playerId.value = id;
      savePlayerID(id);
      await loadPlayer(id);
    };

    const computing = ref(false);
    const computeError = ref('');
    // Why the last solve launches nothing, naming the limit that emptied it. Empty when it launches something.
    const noAnswerMessage = ref('');
    const computedResults = ref<OptimizerSolution[]>([]);
    const inputsValid = computed(() => timeBudgetValid.value && costBudgetsValid.value && !scheduleInvalid.value);
    // Names the field that's blocking a solve, rather than pointing at "the budget" in general.
    const invalidBudgetMessage = computed(() => {
      if (!timeBudgetValid.value) {
        return 'Enter a valid time budget in the sidebar — a positive duration such as 30, 12d12h, or 10h5m.';
      }
      if (gemCostInvalid.value) return 'Enter a valid total gem budget in the sidebar (e.g. 10S).';
      if (craftingCostInvalid.value) return 'Enter a valid maximum crafting cost in the sidebar (e.g. 25M).';
      if (scheduleInvalid.value) return 'Enter the time left in the 2× capacity event in the sidebar (e.g. 48h).';
      return 'Correct the invalid budget in the sidebar.';
    });
    const inventoryRevision = ref(0);
    watch(playerInventory, () => inventoryRevision.value++, { flush: 'sync' });
    // Capture result metadata before inputs can change during a solve.
    const snapshot = shallowRef<{
      time: number;
      inventory: typeof playerInventory.value;
      goldenEggs: number | null;
    } | null>(null);
    // The parts of the ships config the solve reads, other than epic research (`enumerateLaunchOptions` and the
    // mission durations and capacities it prices). The rest (the drop-stats target checkboxes, the legacy
    // only-Henners/Liners flags) is display, and changing it changes no answer, so it does not re-solve.
    const solveShipsConfig = computed(() => {
      const c = effectiveConfig.value;
      return { shipLevels: c.shipLevels, shipVisibility: c.shipVisibility, showNodata: c.showNodata };
    });

    // Compare the meaning of inputs, not their object identity or normalized spelling.
    // Launch enumeration is a deterministic function of config, targets, and effort.
    const questionKey = computed(() =>
      JSON.stringify({
        targets: artifactIds.value,
        config: {
          ...solveShipsConfig.value,
          ftl: effectiveConfig.value.epicResearchFTLLevel,
          zerog: effectiveConfig.value.epicResearchZerogLevel,
        },
        crafting: effectiveCraftingLevel.value,
        previousCrafts: effectivePreviousCraftsOverride.value,
        inventory: inventoryRevision.value,
        time: maxWaitTimeSeconds.value,
        fuel: effectiveFuelByEggCapacity.value
          ? [...effectiveFuelByEggCapacity.value]
          : effectiveFuelTankCapacity.value,
        // The pad's rate follows the tank level, which a by-egg budget above does not show.
        tank: effectiveTankLevel.value,
        price: effectiveGemBudget.value,
        craftBudget: effectiveCraftingBudget.value,
        effort: missionFilters.value.effort,
        schedule: effectiveScheduleArgs.value,
        valid: inputsValid.value,
      })
    );
    const recipeDag = computed<ReturnType<typeof buildRecipeDag>>(() =>
      buildRecipeDag(
        artifactIds.value,
        effectiveCraftingLevel.value,
        playerInventory.value,
        effectivePreviousCraftsOverride.value
      )
    );

    const playerOwnedStock = computed<ReturnType<typeof computeOwnedStock>>(() =>
      computeOwnedStock(playerInventory.value, artifactIds.value, recipeDag.value)
    );

    // Launch-option enumeration stays on the main thread: it is the only step needing the loot dataset, which this bundle already loads.
    // Kept off `computeInputs` so that editing a budget, which cannot change the menu, does not re-enumerate it.
    const launchMenu = computed(() =>
      enumerateLaunchOptions(
        effectiveConfig.value,
        recipeDag.value,
        EFFORT_LAUNCH_PERIOD_SECONDS[missionFilters.value.effort]
      )
    );

    // The prices are likewise a function of the tree and the inventory, not of the cap they are compared against.
    const craftUnitPrices = computed(() => computeCraftUnitPrices(recipeDag.value, playerInventory.value));

    const computeInputs = computed<OptimizerRequestInput | null>(() => {
      if (!inputsValid.value) return null;
      const craftBudget =
        effectiveCraftingBudget.value !== undefined
          ? { capacity: effectiveCraftingBudget.value, unitPrices: craftUnitPrices.value }
          : undefined;
      return {
        options: launchMenu.value,
        recipeDag: recipeDag.value,
        desiredArtifactNodeIds: [...artifactIds.value],
        fuelCapacity: effectiveFuelTankCapacity.value,
        fuelByEggCapacity: effectiveFuelByEggCapacity.value ?? undefined,
        // The one fueling pad, at the output of the tank level, not of the fuel budget, which can be what is stored in it.
        fuelingRate: fuelingRateOfLevel(effectiveTankLevel.value),
        timeCapacityPerSlot: maxWaitTimeSeconds.value,
        // Each absent rather than 0 when off, so a request without sleep or an event carries neither field.
        ...effectiveScheduleArgs.value,
        ownedStock: playerOwnedStock.value,
        // Every launch together costs at most this. There is no separate per-ship ceiling: a ship dearer than the
        // whole budget cannot launch once, so the total excludes it anyway.
        gemBudget: effectiveGemBudget.value,
        craftBudget,
      };
    });

    // Lazy so a page that never opens the planner doesn't pay for the worker
    // bundle.
    let client: OptimizerClient | null = null;
    const optimizerClient = () => (client ??= createOptimizerClient());

    let generation = 0;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    async function runCompute() {
      clearTimeout(debounceTimer);
      const requestGeneration = ++generation;
      const input = computeInputs.value;
      if (!input) {
        computing.value = false;
        return;
      }
      const key = questionKey.value;
      const requestedSnapshot = {
        time: input.timeCapacityPerSlot,
        inventory: playerInventory.value,
        goldenEggs: playerGoldenEggs.value,
      };
      const effort = missionFilters.value.effort;
      computing.value = true;
      computeError.value = '';
      try {
        const solutions = await optimizerClient().run(input);
        if (requestGeneration !== generation || key !== questionKey.value || !inputsValid.value) return;
        if (solutions === null) {
          computing.value = false;
          return;
        }
        snapshot.value = requestedSnapshot;
        computedResults.value = finalizeSolutions(solutions, input.recipeDag);
        const first = computedResults.value[0];
        noAnswerMessage.value = first ? (noAnswerReason(input, first, effort) ?? '') : '';
      } catch (err) {
        if (requestGeneration !== generation) return;
        computeError.value = err instanceof Error ? err.message : String(err);
        noAnswerMessage.value = '';
        computedResults.value = [];
        snapshot.value = null;
      } finally {
        if (requestGeneration === generation) computing.value = false;
      }
    }

    watch(
      [questionKey, loadingPlayer],
      () => {
        ++generation; // Retire even a running request before the debounced replacement starts.
        clearTimeout(debounceTimer);
        computeError.value = '';
        noAnswerMessage.value = '';
        // Keep what is shown until the save arrives; the watcher fires again when it has.
        if (loadingPlayer.value) {
          computing.value = false;
          return;
        }
        computing.value = inputsValid.value;
        if (computing.value) debounceTimer = setTimeout(runCompute, 250);
        else {
          computedResults.value = [];
          snapshot.value = null;
        }
      },
      { immediate: true, flush: 'sync' }
    );

    onUnmounted(() => {
      ++generation;
      clearTimeout(debounceTimer);
      client?.terminate();
    });

    // Why `solution` launches nothing, naming the limit that emptied it, or null when it launches something.
    function noAnswerReason(
      input: OptimizerRequestInput,
      solution: OptimizerSolution,
      effort: EffortLevel
    ): string | null {
      if (input.desiredArtifactNodeIds.length === 0) return 'Pick at least one target artifact to plan for.';
      if (solution.choiceHistory.some(run => run.numShipsLaunched > 0)) return null;
      const time = input.timeCapacityPerSlot;
      const floor = EFFORT_LAUNCH_PERIOD_SECONDS[effort];
      if (floor > time) {
        return `Nothing launches: at ${effort} effort each launch holds a slot for at least ${formatDuration(floor, true)}, longer than the ${formatDuration(time, true)} time budget. Raise the effort or the time budget.`;
      }
      const fitting = input.options.filter(o => o.actualTime <= time);
      if (fitting.length === 0) {
        return `Nothing launches: no mission fits in the ${formatDuration(time, true)} time budget.`;
      }
      const cap = input.gemBudget;
      if (cap !== undefined && !fitting.some(o => o.cost <= cap)) {
        return `Nothing launches: no ship costs ${formatBudgetValue(cap)} gems or less, the total gem budget. Raise the gem budget or remove the limit.`;
      }
      return 'Nothing launches: no mission within these budgets improves the odds for the chosen targets.';
    }

    function artifactDisplay(nodeId: string): { name: string; iconUrl: string } {
      const props = getArtifactTierPropsFromId(nodeId);
      return { name: props.name, iconUrl: iconURL('egginc/' + props.icon_filename, 64) };
    }

    const inventoryTrees = computed(() =>
      artifactIds.value.map(nodeId => ({
        nodeId,
        ...artifactDisplay(nodeId),
        tree: computeInventoryTree(nodeId, recipeDag.value, playerInventory.value),
      }))
    );

    // Against the inventory the solve was asked with, which the live one may have moved on from since.
    const solutionViews = computed(() =>
      computedResults.value.map(solution => ({
        solution,
        ...solutionView(solution, snapshot.value?.inventory ?? null),
      }))
    );

    const dimSolution = computed(() => computing.value && solutionViews.value.length > 0);

    return {
      waitTimeDays,
      updateWaitTime,
      dimSolution,
      snapshot,
      inputsValid,
      timeBudgetValid,
      invalidBudgetMessage,
      computing,
      computeError,
      noAnswerMessage,
      loadingPlayer,
      playerLoadError,
      playerId,
      submitPlayerId,
      playerInventory,
      inventoryTrees,
      solutionViews,
    };
  },
});
</script>
