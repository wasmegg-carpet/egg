<template>
  <tippy
    tag="div"
    class="h-8 relative"
    :theme="'light'"
    :interactive="true"
    v-bind="{
      content: tooltipContent,
      allowHTML: true,
      maxWidth: 'none',
      trigger: hasTooltipContent ? 'mouseenter focus click' : 'manual',
    }"
  >
    <div class="h-3 relative top-2.5 rounded-full overflow-hidden">
      <div class="w-full h-full bg-gray-200 absolute"></div>
      <div
        v-if="eggsLaidOfflineAdjusted !== 0"
        class="ProgressBar--striped h-full absolute rounded-full"
        :style="{ width: computePercentage(eggsLaidOfflineAdjusted) }"
      ></div>
      <div
        v-if="eggsLaidOnlineAdjusted !== 0"
        class="h-full bg-green-300 absolute rounded-full"
        :style="{ width: computePercentage(eggsLaidOnlineAdjusted) }"
      ></div>
      <div class="h-full bg-green-500 absolute rounded-full" :style="{ width: computePercentage(eggsLaid) }"></div>
      <template v-if="targetModeThresholds.length >= 10">
        <div
          v-for="(threshold, index) in targetModeThresholds"
          :key="`te-tick-${index}`"
          class="absolute top-0 bottom-0 w-0.5 bg-gray-600/70"
          :style="{ left: computePercentage(threshold) }"
        ></div>
      </template>
    </div>
    <div
      v-if="progressMode !== 'target'"
      class="h-8 w-8 absolute top-0 transform -translate-x-1/2"
      :style="{ left: computePercentage(eggsLaidOfflineAdjusted) }"
    >
      <base-icon :icon-rel-path="eggIconPath(egg)" :size="64" class="block h-8 w-8" />
    </div>
    <template v-if="targetModeThresholds.length < 10">
      <div
        v-for="(threshold, index) in targetModeThresholds"
        :key="`te-threshold-${index}`"
        class="h-8 absolute top-0 flex items-center transform -translate-x-1/2"
        :style="{ left: computePercentage(threshold) }"
      >
        <base-icon icon-rel-path="egginc/egg_truth.png" :size="64" class="block h-7 w-7" />
      </div>
    </template>
    <div class="h-8 w-8 absolute top-0 transform -translate-x-1/2" :style="{ left: '100%' }">
      <base-icon icon-rel-path="egginc/egg_truth.png" :size="64" class="block h-8 w-8" />
    </div>
  </tippy>
</template>

<script lang="ts">
import { computed, defineComponent, PropType, toRefs, watch } from 'vue';
import { Tippy } from 'vue-tippy';
import dayjs from 'dayjs';

import {
  ei,
  eggName,
  formatDuration,
  formatEIValue,
  fmtApprox,
  rewardAmountDisplay,
  rewardIconPath,
  rewardName,
  trimTrailingZeros,
  eggIconPath,
  nextTruthEggThreshold,
  projectEggsLaid,
  TE_BREAKPOINTS,
  virtueEggs,
} from '@/lib';
import BaseIcon from 'ui/components/BaseIcon.vue';
import { intlLocale, roundToMinute } from '@/lib/locale';

function percentage(x: number, y: number, decimals = 3): string {
  return `${trimTrailingZeros((Math.min(x / y, 1) * 100).toFixed(decimals))}%`;
}

export default defineComponent({
  components: {
    Tippy,
    BaseIcon,
  },
  props: {
    targetTE: {
      type: Number,
      required: true,
    },
    te: {
      type: Number,
      required: true,
    },
    eggsLaid: {
      type: Number,
      required: true,
    },
    eggsLaidOnlineAdjusted: {
      type: Number,
      default: 0,
      required: false,
    },
    eggsLaidOfflineAdjusted: {
      type: Number,
      required: true,
    },
    eggLayingRate: {
      type: Number,
      required: true,
    },
    syncELR: {
      type: Number,
      default: 0,
    },
    populationAtCap: {
      type: Boolean,
      default: false,
    },
    backup: {
      type: Object as PropType<ei.IBackup>,
      required: true,
    },
    egg: {
      type: Number as PropType<ei.Egg>,
      required: true,
    },
    showSpoilers: {
      type: Boolean,
      default: true,
    },
    showThresholdSpoilers: {
      type: Boolean,
      default: true,
    },
    progressMode: {
      type: String as PropType<'next-te' | 'target'>,
      default: 'next-te',
    },
    earnedTE: {
      type: Number,
      default: 0,
    },
    discoveredThresholds: {
      type: Array as PropType<number[]>,
      default: () => [],
    },
  },
  emits: ['time-to-target'],
  setup(props, { emit }) {
    const {
      eggsLaidOfflineAdjusted,
      eggsLaidOnlineAdjusted,
      eggLayingRate,
      backup,
      egg,
      te,
      targetTE,
      progressMode,
      discoveredThresholds,
    } = toRefs(props);
    const onVirtue = computed(() => virtueEggs.includes(backup.value.farms?.at(0)?.eggType || ei.Egg.UNKNOWN));
    const nextTruthEggTargets = computed(() => ({
      offline: nextTruthEggThreshold(eggsLaidOfflineAdjusted.value),
      online: nextTruthEggThreshold(eggsLaidOnlineAdjusted.value),
    }));

    // Target TE mode starts at the earned Truth Egg level (pending TEs excluded).
    const rangeStart = computed(() => {
      const level = progressMode.value === 'target' ? props.earnedTE : te.value;
      return level > 0 ? TE_BREAKPOINTS[level - 1] : 0;
    });

    // Start of the TE currently being earned (earned + pending level), used for durations.
    const currentTeStart = computed(() => (te.value > 0 ? TE_BREAKPOINTS[te.value - 1] : 0));

    const rangeEnd = computed(() => {
      const nextThreshold = nextTruthEggTargets.value.offline;
      if (progressMode.value !== 'target') {
        return nextThreshold;
      }
      const targetThreshold = TE_BREAKPOINTS[targetTE.value - 1];
      return isFinite(targetThreshold) ? targetThreshold : nextThreshold;
    });

    // Truth Egg thresholds that fall between the current level and the target,
    // rendered as icons along the bar in "progress to target" mode.
    const targetModeThresholds = computed(() => {
      if (progressMode.value !== 'target') {
        return [];
      }
      const start = rangeStart.value;
      const end = rangeEnd.value;
      const thresholds: number[] = [];
      const startLevel = Math.max(props.earnedTE, 0) + 1;
      for (let level = startLevel; level < targetTE.value; level++) {
        const threshold = TE_BREAKPOINTS[level - 1];
        if (threshold !== undefined && threshold > start && threshold < end) {
          thresholds.push(threshold);
        }
      }
      return thresholds;
    });

    const shouldShowThresholdAtIndex = (index: number) => {
      const threshold = TE_BREAKPOINTS[te.value + index];
      const result = discoveredThresholds.value.includes(threshold);

      return result;
    };

    // Whole duration of the current (next) TE. At the population cap the delivery rate is
    // constant, so it is (next threshold - current TE threshold) / current rate. Below the
    // cap, the eggs already laid toward this TE are counted at the rate from the last sync
    // and added to the projected remaining time.
    const currentTeWholeDuration = computed(() => {
      const start = currentTeStart.value;
      const end = TE_BREAKPOINTS[te.value];
      if (end === undefined) {
        return undefined;
      }
      if (props.populationAtCap) {
        return props.eggLayingRate > 0 && end > start ? (end - start) / props.eggLayingRate : undefined;
      }
      const remaining = timeToThresholds.value[0];
      if (props.syncELR <= 0 || remaining === undefined || !isFinite(remaining)) {
        return undefined;
      }
      const pastEggs = Math.max(0, eggsLaidOfflineAdjusted.value - start);
      return pastEggs / props.syncELR + Math.max(0, remaining);
    });

    const computePercentage = (val: number, decimals = 3) => {
      const start = rangeStart.value;
      const end = rangeEnd.value;
      // If end <= start (shouldn't happen unless error or maxed), return 100% or 0%
      if (end <= start) return val >= end ? '100%' : '0%';
      const ratio = (val - start) / (end - start);
      return `${trimTrailingZeros((Math.min(Math.max(ratio, 0), 1) * 100).toFixed(decimals))}%`;
    };

    const timeToThresholds = computed(() => {
      const times = [];
      let currentThreshold = nextTruthEggThreshold(eggsLaidOfflineAdjusted.value);
      const numThresholds = targetTE.value - te.value < 5 ? 5 : targetTE.value - te.value;

      for (let i = 0; i < numThresholds; i++) {
        times.push(projectEggsLaid(backup.value, currentThreshold, eggLayingRate.value != 0, egg.value));
        currentThreshold = nextTruthEggThreshold(currentThreshold);
      }

      return times;
    });

    const time = computed(() => timeToThresholds.value[0]);

    const targetDateTimes = computed(() => {
      const SECONDS_IN_100_YEARS = 100 * 365.25 * 24 * 60 * 60;
      const currentYear = dayjs().year();
      const formatter = new Intl.DateTimeFormat(intlLocale, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
      return timeToThresholds.value.map(timeToTarget => {
        if (timeToTarget > SECONDS_IN_100_YEARS) {
          return `After ${currentYear + 100}`;
        }
        if (!Number.isFinite(timeToTarget) || timeToTarget < 0) {
          return '\u2013';
        }
        return formatter.format(roundToMinute(dayjs().add(timeToTarget, 'seconds').toDate()));
      });
    });

    // Trim zero components (so sub-day durations have no "0d") and drop the
    // minutes once the duration is over a day, to save horizontal space.
    const formatTableDuration = (seconds: number) => {
      const formatted = formatDuration(seconds, true);
      return seconds > 86400 ? formatted.replace(/\d+m$/, '') : formatted;
    };

    // Shared content for the bar and both icons' popups.
    const hasTooltipContent = computed(() => props.showThresholdSpoilers && onVirtue.value);

    const tooltipContent = computed(() => {
      if (!hasTooltipContent.value) {
        return '';
      }

      const targetRowIndex = targetTE.value - te.value - 1;
      const rows = timeToThresholds.value
        .map((timeToTarget, index) => {
          const perTe =
            index === 0
              ? (currentTeWholeDuration.value ?? timeToTarget)
              : timeToTarget - timeToThresholds.value[index - 1];
          const rowClass = index === targetRowIndex ? 'text-xs font-semibold text-[#56b4e9]' : 'text-xs';
          return (
            `<div class="${rowClass}">${index + 1 + te.value}</div>` +
            `<div class="${rowClass}">${formatEIValue(TE_BREAKPOINTS[index + te.value], { decimals: 2 })}</div>` +
            `<div class="${rowClass}">${formatTableDuration(timeToTarget)}</div>` +
            `<div class="${rowClass}">${formatTableDuration(perTe)}</div>` +
            `<div class="${rowClass} font-mono">${targetDateTimes.value[index]}</div>`
          );
        })
        .join('');

      return (
        `<div class="text-left">Next ${timeToThresholds.value.length} Truth Eggs Expected In:` +
        `<div class="grid grid-cols-[auto_auto_auto_auto_1fr] gap-x-2">` +
        `<div class="font-semibold text-xs">TE</div>` +
        `<div class="font-semibold text-xs">Target</div>` +
        `<div class="font-semibold text-xs">Time</div>` +
        `<div class="font-semibold text-xs">Per TE</div>` +
        `<div class="font-semibold text-xs">Target Date</div>` +
        rows +
        `</div>` +
        `<div class="text-xs mt-2">Assuming offline IHR</div>` +
        `</div>`
      );
    });

    // Watch for time to target update and emit
    const updateTimeToTarget = () => {
      let time = 0;
      if (te.value < targetTE.value) {
        // timeToThresholds indices: 0 -> te + 1
        // We want level = targetTE
        // index = targetTE - te - 1
        const index = targetTE.value - te.value - 1;
        if (index >= 0 && index < timeToThresholds.value.length) {
          time = timeToThresholds.value[index];
        }
      }
      emit('time-to-target', { egg: egg.value, time });
    };

    watch(timeToThresholds, updateTimeToTarget, { immediate: true });

    return {
      percentage,
      computePercentage,
      rewardIconPath,
      rewardName,
      rewardAmountDisplay,
      formatDuration,
      formatEIValue,
      fmtApprox,
      // target does a non-null assertion on targetAmount to avoid typing problem in the template.
      target: (goal: ei.Contract.IGoal) => goal.targetAmount!,
      eggIconPath,
      eggName,
      onVirtue,
      time,
      timeToThresholds,
      tooltipContent,
      hasTooltipContent,
      nextTruthEggTargets,
      targetDateTimes,
      TE_BREAKPOINTS,
      targetModeThresholds,
      shouldShowThresholdAtIndex,
    };
  },
});
</script>
