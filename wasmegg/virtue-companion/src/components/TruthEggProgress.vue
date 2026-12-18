<template>
  <div>
    <div class="flex flex-col gap-2 mb-4">
      <div class="flex flex-wrap items-center gap-2">
        <label class="text-sm font-medium">Target TE:</label>
        <input
          :value="displayGlobalTargetTE"
          type="number"
          min="1"
          max="98"
          class="w-20 px-2 py-1 border border-gray-300 rounded text-sm"
          @input="updateGlobalTargetTE"
        />
      </div>

      <div class="flex flex-wrap items-center gap-x-3">
        <span class="text-sm font-medium">Progress Bar:</span>
        <label class="flex items-center">
          <input
            id="progress-next-te"
            v-model="progressMode"
            type="radio"
            value="next-te"
            class="h-4 w-4 text-green-600 border-gray-300 focus:outline-none focus:ring-0 focus:ring-offset-0"
          />
          <span class="ml-2 text-sm text-gray-600">Next TE</span>
        </label>
        <label class="flex items-center">
          <input
            id="progress-target"
            v-model="progressMode"
            type="radio"
            value="target"
            class="h-4 w-4 text-green-600 border-gray-300 focus:outline-none focus:ring-0 focus:ring-offset-0"
          />
          <span class="ml-2 text-sm text-gray-600">Target TE</span>
        </label>
      </div>
    </div>
    <template v-if="virtueEggs.includes(egg)">
      <!-- Current Virtue Egg -->
      <div class="flex items-start space-x-2 p-2 bg-gray-50 rounded-lg mb-2">
        <img :src="iconURL(eggIconPath(egg), 64)" class="h-6 w-6" />
        <div class="flex-1">
          <div class="flex items-center justify-between gap-2">
            <div class="font-medium">{{ eggName(egg) }} ({{ virtuePurpose(egg) }})</div>
            <label class="flex items-center space-x-1 text-sm text-gray-600 shrink-0">
              <span>Target TE</span>
              <input
                :value="displayTargetTE(egg - 50)"
                type="number"
                :min="minimumTargetTE(egg - 50)"
                max="98"
                class="w-12 px-1 py-1.5 border border-gray-300 rounded text-sm"
                @input="updateTargetTE(egg - 50, $event)"
                @blur="commitTargetTE(egg - 50)"
              />
            </label>
          </div>
          <div class="text-sm text-gray-600">
            <div>
              {{ truthEggs[egg - 50] }}
              <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 mb-1" />
              earned
            </div>
            <div>
              <template v-if="truthEggsPendingAdjusted.offline > truthEggsPendingAdjusted.online">
                {{ truthEggsPendingAdjusted.online }} -
              </template>
              {{ truthEggsPendingAdjusted.offline }}
              <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 mb-1" /> pending
            </div>
            <div class="mr-5">
              <truth-egg-progress-bar
                :target-t-e="targetTEForEgg(egg)"
                :te="truthEggs[egg - 50] + truthEggsPendingAdjusted.offline"
                :eggs-laid="activeEOVDelivered"
                :eggs-laid-offline-adjusted="activeEOVDeliveredAdjusted.offline"
                :eggs-laid-online-adjusted="activeEOVDeliveredAdjusted.online"
                :egg-laying-rate="currentELR"
                :earned-t-e="truthEggs[egg - 50]"
                :sync-e-l-r="syncELR"
                :population-at-cap="populationAtCap"
                :egg="egg"
                :backup="backup"
                :show-spoilers="shouldShowThreshold(eovDelivered[egg - 50])"
                :show-threshold-spoilers="showThresholdSpoilers"
                :progress-mode="progressMode"
                :discovered-thresholds="discoveredThresholds"
                @time-to-target="handleTimeUpdate"
              />
            </div>
            <div>
              {{ fmtApprox(activeEOVDeliveredAdjusted.online) }}
              <template v-if="activeEOVDeliveredAdjusted.offline > 1.01 * activeEOVDeliveredAdjusted.online">
                - {{ fmtApprox(activeEOVDeliveredAdjusted.offline) }}
              </template>
              <template v-if="showSecondNumberForEgg(egg, activeEOVDeliveredAdjusted.offline)">
                /
                {{ fmtApprox(secondNumberForEgg(egg, activeEOVDeliveredAdjusted.offline)) }}
                ({{ fmtApprox(remainingForEgg(egg, activeEOVDeliveredAdjusted.offline)) }} remaining)
              </template>
              <template v-else> delivered</template>
            </div>
          </div>
        </div>
      </div>
    </template>
    <!-- Other Virtue Eggs -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 my-2">
      <div
        v-for="vegg in virtueEggs.filter((_, i) => i + 50 !== egg)"
        :key="vegg"
        class="flex items-start space-x-2 p-2 bg-gray-50 rounded-lg"
      >
        <img :src="iconURL(eggIconPath(vegg), 64)" class="h-6 w-6" />
        <div class="flex-1">
          <div class="flex items-center justify-between gap-2">
            <div class="font-medium">{{ eggName(vegg) }} ({{ virtuePurpose(vegg) }})</div>
            <label class="flex items-center space-x-1 text-sm text-gray-600 shrink-0">
              <span>Target TE</span>
              <input
                :value="displayTargetTE(vegg - 50)"
                type="number"
                :min="minimumTargetTE(vegg - 50)"
                max="98"
                class="w-12 px-1 py-1.5 border border-gray-300 rounded text-sm"
                @input="updateTargetTE(vegg - 50, $event)"
                @blur="commitTargetTE(vegg - 50)"
              />
            </label>
          </div>
          <div class="text-sm text-gray-600">
            <div>
              {{ truthEggs[vegg - 50] }}
              <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 mb-1" />
              earned
            </div>
            <div>
              {{ truthEggsPending[vegg - 50] }}
              <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 mb-1" /> pending
            </div>
            <div class="mr-5">
              <truth-egg-progress-bar
                :target-t-e="targetTEForEgg(vegg)"
                :te="truthEggs[vegg - 50] + truthEggsPending[vegg - 50]"
                :eggs-laid="eovDelivered[vegg - 50]"
                :eggs-laid-offline-adjusted="eovDelivered[vegg - 50]"
                :egg-laying-rate="0"
                :earned-t-e="truthEggs[vegg - 50]"
                :backup="backup"
                :egg="vegg"
                :show-spoilers="shouldShowThreshold(eovDelivered[vegg - 50])"
                :show-threshold-spoilers="showThresholdSpoilers"
                :progress-mode="progressMode"
                :discovered-thresholds="discoveredThresholds"
                @time-to-target="handleTimeUpdate"
              />
            </div>
            <div v-if="showSecondNumberForEgg(vegg, eovDelivered[vegg - 50])">
              {{ fmtApprox(eovDelivered[vegg - 50]) }} /
              {{ fmtApprox(secondNumberForEgg(vegg, eovDelivered[vegg - 50])) }}
              ({{ fmtApprox(remainingForEgg(vegg, eovDelivered[vegg - 50])) }} remaining)
            </div>
            <div v-else>{{ fmtApprox(eovDelivered[vegg - 50]) }} delivered</div>
          </div>
        </div>
      </div>
    </div>
    <!-- Total Truth Eggs -->
    <div class="flex items-center space-x-2 p-2 bg-gray-50 rounded-lg">
      <img :src="iconURL('egginc/egg_truth.png', 64)" class="h-6 w-6" />
      <div class="flex-1">
        <div class="font-medium">Total Truth Eggs</div>
        <div class="text-sm text-gray-600">
          <div>
            {{ totalTruthEggs }}
            <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 mb-1" />
            earned
          </div>
          <div>
            {{ totalTruthEggsPending }}
            <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 mb-1" /> pending
          </div>
          <div>
            {{ totalTargetTEs }}
            <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 mb-1" /> targeted
          </div>
          <div>{{ fmtApprox(currentTotalDelivered) }} Virtue Eggs delivered</div>
          <div class="mt-2">
            <div
              v-tippy="{ content: totalProgressTooltip, allowHTML: true }"
              class="h-3 relative rounded-full overflow-hidden bg-gray-200"
            >
              <div
                v-if="totalPercentage !== 0"
                class="ProgressBar--striped h-full absolute rounded-full transition-all duration-300"
                :style="{ width: `${totalPercentage}%` }"
              ></div>
              <div
                v-if="totalPercentageOnline !== 0"
                class="h-full bg-green-300 absolute rounded-full transition-all duration-300"
                :style="{ width: `${totalPercentageOnline}%` }"
              ></div>
              <div
                class="h-full bg-green-500 absolute rounded-full transition-all duration-300"
                :style="{ width: `${totalPercentageConfirmed}%` }"
              ></div>
            </div>
            <div class="text-xs text-center mt-1 text-gray-500">
              <template v-if="targetThresholdsKnown">
                {{ fmtApprox(displayedTotalProgress) }} / {{ fmtApprox(displayedTotalGoal) }} ({{
                  totalPercentage.toFixed(2)
                }}%) towards {{ totalTargetTEs }}<img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 align-top" />

                ({{ fmtApprox(displayedTotalGoal - displayedTotalProgress) }} remaining)
              </template>
              <template v-else>
                {{ fmtApprox(currentTotalDelivered) }} eggs delivered towards {{ totalTargetTEs }}
                <img :src="iconURL('egginc/egg_truth.png', 64)" class="inline h-4 w-4 align-top" />
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, PropType, computed, ref, watch, toRefs, reactive } from 'vue';
import {
  ei,
  iconURL,
  eggIconPath,
  eggName,
  virtuePurpose,
  fmtApprox,
  nextTruthEggThreshold,
  virtueEggs,
  TE_BREAKPOINTS,
  getLocalStorage,
  setLocalStorage,
  formatDuration,
} from '@/lib';
import TruthEggProgressBar from '@/components/TruthEggProgressBar.vue';
import { intlLocale, roundToMinute } from '@/lib/locale';
import dayjs from 'dayjs';

export default defineComponent({
  name: 'TruthEggProgress',
  components: { TruthEggProgressBar },
  props: {
    targetTE: { type: Number, required: true },
    targetTEs: { type: Array as PropType<number[]>, default: () => [] },
    showThresholdSpoilers: { type: Boolean, required: true },
    egg: { type: Number, required: true },
    backup: { type: Object as PropType<ei.IBackup>, required: true },
    truthEggs: { type: Array as PropType<number[]>, required: true },
    truthEggsPendingAdjusted: { type: Object as PropType<{ offline: number; online: number }>, required: true },
    activeEOVDelivered: { type: Number, required: true },
    activeEOVDeliveredAdjusted: { type: Object as PropType<{ offline: number; online: number }>, required: true },
    currentELR: { type: Number, required: true },
    syncELR: { type: Number, default: 0 },
    populationAtCap: { type: Boolean, required: true },
    eovDelivered: { type: Array as PropType<number[]>, required: true },
    truthEggsPending: { type: Array as PropType<number[]>, required: true },
    totalTruthEggs: { type: Number, required: true },
    totalTruthEggsPending: { type: Number, required: true },
    totaleovDelivered: { type: Number, required: true },
    discoveredThresholds: { type: Array as PropType<number[]>, required: true },
  },
  emits: ['update:targetTE', 'update:targetTEs'],
  setup(props, { emit }) {
    const {
      backup,
      targetTE,
      showThresholdSpoilers,
      egg,
      activeEOVDeliveredAdjusted,
      eovDelivered,
      truthEggs,
      truthEggsPending,
      discoveredThresholds,
    } = toRefs(props);

    // Typed text is tracked locally so clearing a field isn't overwritten when this
    // component re-renders (the parent refreshes every 200ms).
    const globalTargetTEInput = ref<string | null>(null);
    const targetTEInputs = ref<(string | undefined)[]>([]);

    watch(
      () => props.targetTE,
      () => {
        globalTargetTEInput.value = null;
      }
    );

    watch(
      () => props.targetTEs,
      () => {
        targetTEInputs.value = [];
      }
    );

    const displayGlobalTargetTE = computed(() => globalTargetTEInput.value ?? `${props.targetTE}`);
    const displayTargetTE = (index: number) => targetTEInputs.value[index] ?? `${props.targetTEs[index]}`;

    const updateGlobalTargetTE = (event: Event) => {
      const raw = (event.target as HTMLInputElement).value;
      globalTargetTEInput.value = raw;
      const value = parseFloat(raw);
      if (isFinite(value)) {
        emit('update:targetTE', value);
      }
    };

    // A target can't be below the truth eggs already earned (plus pending) on that egg.
    const attainedTEs = computed(() =>
      virtueEggs.map((_, index) => (truthEggs.value[index] || 0) + (truthEggsPending.value[index] || 0))
    );
    const minimumTargetTE = (index: number) => Math.min(98, Math.max(1, attainedTEs.value[index] || 0));

    const updateTargetTE = (index: number, event: Event) => {
      const raw = (event.target as HTMLInputElement).value;
      targetTEInputs.value[index] = raw;
      const value = parseInt(raw, 10);
      if (!isFinite(value)) {
        return;
      }
      // Allow partial typing below the floor; it's clamped on blur.
      if (value < minimumTargetTE(index)) {
        return;
      }
      const updated = [...props.targetTEs];
      updated[index] = Math.min(98, value);
      emit('update:targetTEs', updated);
    };

    // On blur, clamp the stored target into [earned + pending, 98] and drop the draft.
    const commitTargetTE = (index: number) => {
      targetTEInputs.value[index] = undefined;
      const minimum = minimumTargetTE(index);
      const current = Math.min(98, Math.max(1, Math.round(Number(props.targetTEs[index])) || 1));
      const clamped = Math.min(98, Math.max(minimum, current));
      if (clamped !== current) {
        const updated = [...props.targetTEs];
        updated[index] = clamped;
        emit('update:targetTEs', updated);
      }
    };

    // Target TE of each virtue egg, indexed by eovEarned/eggsDelivered index (egg - 50).
    const targetTEsForEggs = computed(() =>
      virtueEggs.map((_, index) => {
        const target = Math.max(Number(props.targetTEs[index]), minimumTargetTE(index));
        const clamped = Math.min(98, Math.max(1, target));
        return isFinite(clamped) ? clamped : 1;
      })
    );

    const targetTEForEgg = (virtueEgg: number) => targetTEsForEggs.value[virtueEgg - 50] ?? targetTE.value;

    const PROGRESS_MODE_KEY = 'progressMode';
    const progressMode = ref<'next-te' | 'target'>(
      getLocalStorage(PROGRESS_MODE_KEY) === 'target' ? 'target' : 'next-te'
    );

    watch(progressMode, () => {
      setLocalStorage(PROGRESS_MODE_KEY, progressMode.value);
    });

    const onVirtue = computed(() => virtueEggs.includes(backup.value.farms?.at(0)?.eggType || ei.Egg.UNKNOWN));
    const shouldShowThreshold = (currentDelivered: number) => {
      const threshold = nextTruthEggThreshold(currentDelivered);
      return showThresholdSpoilers.value || discoveredThresholds.value.includes(threshold);
    };

    const targetThresholds = computed(() =>
      targetTEsForEggs.value.map(target => TE_BREAKPOINTS[target - 1] || Infinity)
    );

    const maxTargetTE = computed(() => Math.max(...targetTEsForEggs.value));

    // TEs targeted across every egg; effective targets already include the
    // earned + pending floor where that exceeds the configured target.
    const totalTargetTEs = computed(() => targetTEsForEggs.value.reduce((sum, target) => sum + target, 0));

    // Second figure under the bar: the target threshold in Target TE mode, otherwise
    // the next Truth Egg threshold (subject to spoiler discovery).
    const secondNumberForEgg = (virtueEgg: number, delivered: number) => {
      const targetThreshold = targetThresholds.value[virtueEgg - 50];
      return progressMode.value === 'target' && isFinite(targetThreshold)
        ? targetThreshold
        : nextTruthEggThreshold(delivered);
    };
    const remainingForEgg = (virtueEgg: number, delivered: number) =>
      Math.max(0, secondNumberForEgg(virtueEgg, delivered) - delivered);
    const showSecondNumberForEgg = (virtueEgg: number, delivered: number) => {
      const targetThreshold = targetThresholds.value[virtueEgg - 50];
      return progressMode.value === 'target' && isFinite(targetThreshold) ? true : shouldShowThreshold(delivered);
    };

    const targetThresholdsKnown = computed(() => {
      const maxAchievableTE = Math.max(...truthEggs.value.map((earned, i) => earned + truthEggsPending.value[i]));
      return showThresholdSpoilers.value || maxTargetTE.value <= maxAchievableTE;
    });

    // Eggs delivered across all virtue eggs. The active egg uses its projected eggs laid
    // (based on online or offline IHR) instead of the confirmed value.
    const totalDelivered = (estimate: 'confirmed' | 'online' | 'offline', capAtTarget: boolean) => {
      let sum = 0;
      for (let i = 0; i < virtueEggs.length; i++) {
        const threshold = targetThresholds.value[i];
        if (capAtTarget && !isFinite(threshold)) {
          continue;
        }

        let amount = eovDelivered.value[i];
        if (egg.value >= 50 && i === egg.value - 50) {
          amount =
            estimate === 'offline'
              ? activeEOVDeliveredAdjusted.value.offline
              : estimate === 'online'
                ? activeEOVDeliveredAdjusted.value.online
                : props.activeEOVDelivered;
        }
        sum += capAtTarget ? Math.min(amount, threshold) : amount;
      }
      return sum;
    };

    const totalProgress = computed(() => totalDelivered('offline', true));
    const totalProgressOnline = computed(() => totalDelivered('online', true));
    const totalProgressConfirmed = computed(() => totalDelivered('confirmed', true));

    const totalGoal = computed(() =>
      targetThresholds.value.reduce((sum, threshold) => sum + (isFinite(threshold) ? threshold : 0), 0)
    );

    // Relative progress starts at the eggs delivered corresponding to the truth eggs already earned,
    // without going past each egg's target (targets can be at or below what's already earned).
    const totalRangeStart = computed(() => {
      let start = 0;
      for (let i = 0; i < virtueEggs.length; i++) {
        const threshold = targetThresholds.value[i];
        if (!isFinite(threshold)) {
          continue;
        }
        const earned = truthEggs.value[i] || 0;
        const earnedThreshold = earned > 0 ? TE_BREAKPOINTS[earned - 1] || 0 : 0;
        start += Math.min(earnedThreshold, threshold);
      }
      return start;
    });

    const totalRelativeProgress = computed(() => Math.max(0, totalProgress.value - totalRangeStart.value));
    const totalRelativeGoal = computed(() => Math.max(0, totalGoal.value - totalRangeStart.value));
    // Relative mode only when the configured target sits above an egg's earned TE.
    // Targets at or below what's earned fall back to absolute progress, even though the
    // earned+pending floor raises the effective target (pending TEs don't count here).
    const hasTargetAboveEarned = computed(() =>
      virtueEggs.some((_, index) => {
        const configured = Number(props.targetTEs[index]);
        return isFinite(configured) && configured > (truthEggs.value[index] || 0);
      })
    );
    const useRelativeRange = computed(() => hasTargetAboveEarned.value && totalRelativeGoal.value > 0);
    const displayedTotalProgress = computed(() =>
      useRelativeRange.value ? totalRelativeProgress.value : totalProgress.value
    );
    const displayedTotalGoal = computed(() => (useRelativeRange.value ? totalRelativeGoal.value : totalGoal.value));

    const percentageOfGoal = (value: number) => {
      const start = totalRangeStart.value;
      const end = totalGoal.value;
      if (end <= start) {
        return value >= end ? 100 : 0;
      }
      return Math.min(Math.max(((value - start) / (end - start)) * 100, 0), 100);
    };

    const totalPercentage = computed(() => percentageOfGoal(totalProgress.value));
    const totalPercentageOnline = computed(() => percentageOfGoal(totalProgressOnline.value));
    const totalPercentageConfirmed = computed(() => percentageOfGoal(totalProgressConfirmed.value));

    const currentTotalDelivered = computed(() => totalDelivered('offline', false));

    const timeEstimates = reactive(new Map<number, number>());
    const handleTimeUpdate = ({ egg, time }: { egg: number; time: number }) => {
      timeEstimates.set(egg, time);
    };

    const totalTime = computed(() => {
      let sum = 0;
      for (const t of timeEstimates.values()) {
        sum += t;
      }
      // If any of the expected eggs are missing from map, we might be incomplete?
      // But map fills up as components mount.
      // Assuming 5 virtue eggs.
      return sum;
    });

    const totalTargetDate = computed(() => {
      const SECONDS_IN_100_YEARS = 100 * 365.25 * 24 * 60 * 60;
      if (totalTime.value > SECONDS_IN_100_YEARS) {
        const currentYear = dayjs().year();
        return `after ${currentYear + 100}`;
      }
      if (!Number.isFinite(totalTime.value) || totalTime.value < 0) {
        return '\u2013';
      }
      const formatter = new Intl.DateTimeFormat(intlLocale, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      return formatter.format(roundToMinute(dayjs().add(totalTime.value, 'seconds').toDate()));
    });

    const totalEggsToTarget = computed(() => {
      let sum = 0;
      for (let i = 0; i < virtueEggs.length; i++) {
        const threshold = targetThresholds.value[i];
        if (!isFinite(threshold)) {
          continue;
        }

        let amount = eovDelivered.value[i];
        if (egg.value >= 50 && i === egg.value - 50) {
          amount = activeEOVDeliveredAdjusted.value.offline;
        }
        // Eggs needed = MAX(0, threshold - delivered)
        sum += Math.max(0, threshold - amount);
      }
      return sum;
    });

    const totalProgressTooltip = computed(() => {
      const rows: [string, string][] = [['Confirmed delivered:', fmtApprox(totalProgressConfirmed.value)]];
      if (totalProgressOnline.value === totalProgress.value) {
        if (totalProgress.value > totalProgressConfirmed.value) {
          rows.push(['Current estimate:', fmtApprox(totalProgress.value)]);
        }
      } else {
        if (totalProgressOnline.value > totalProgressConfirmed.value) {
          rows.push(['Current estimate (using online ihr):', fmtApprox(totalProgressOnline.value)]);
        }
        if (totalProgress.value > totalProgressConfirmed.value) {
          rows.push(['Current estimate (using offline ihr):', fmtApprox(totalProgress.value)]);
        }
      }
      if (totalTime.value > 0 && onVirtue.value) {
        if (targetThresholdsKnown.value) {
          rows.push(
            ['Remaining eggs needed:', fmtApprox(totalEggsToTarget.value)],
            ['Estimated time:', formatDuration(totalTime.value)],
            ['Expected completion:', totalTargetDate.value]
          );
        } else {
          rows.push(['Remaining eggs needed:', '???'], ['Estimated time:', '???'], ['Expected completion:', '???']);
        }
      }
      const cells = rows
        .map(
          ([label, value]) =>
            `<div class='text-right whitespace-nowrap'>${label}</div><div class='text-left text-blue-300'>${value}</div>`
        )
        .join('');
      return `<div class='text-xs grid grid-cols-[auto_auto] gap-x-2 text-left'>${cells}</div>`;
    });

    return {
      iconURL,
      eggIconPath,
      eggName,
      virtuePurpose,
      fmtApprox,
      nextTruthEggThreshold,
      virtueEggs,
      shouldShowThreshold,
      updateGlobalTargetTE,
      displayGlobalTargetTE,
      displayTargetTE,
      minimumTargetTE,
      commitTargetTE,
      targetTEForEgg,
      updateTargetTE,
      targetThresholdsKnown,
      totalTargetTEs,
      secondNumberForEgg,
      remainingForEgg,
      showSecondNumberForEgg,
      totalProgress,
      totalGoal,
      displayedTotalProgress,
      displayedTotalGoal,
      totalPercentage,
      totalPercentageOnline,
      totalPercentageConfirmed,
      totalProgressTooltip,
      currentTotalDelivered,
      progressMode,
      handleTimeUpdate,
      totalTime,
      totalTargetDate,
      totalEggsToTarget,
      formatDuration,
      onVirtue,
    };
  },
});
</script>
