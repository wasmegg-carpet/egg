<!-- eslint-disable vue/multi-word-component-names -->
<template>
  <main class="flex-1 max-w-ultrawide w-full mx-auto mt-6 ultrawide:px-4">
    <div class="bg-white dark:bg-gray-800 shadow overflow-hidden ultrawide:rounded-lg">
      <div
        class="px-4 sm:px-6 py-3 text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-700 flex items-center justify-between space-x-3"
      >
        <span class="text-sm font-medium truncate">
          {{ title }}
        </span>
        <div class="flex items-center flex-shrink-0 space-x-2">
          <label
            class="flex items-center text-xs cursor-pointer select-none"
            title="Wrap role mentions in backticks so the copied text doesn't ping anyone (for testing)"
          >
            <input
              v-model="noPing"
              type="checkbox"
              class="h-4 w-4 mr-2 text-green-600 bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-500 rounded focus:ring-0 focus:ring-offset-0 !duration-0"
            />
            No pings
          </label>
          <button
            type="button"
            class="inline-flex items-center p-1 border border-gray-300 dark:border-gray-500 rounded-md shadow-sm text-gray-600 dark:text-gray-200 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 focus:outline-none disabled:opacity-40 disabled:cursor-default !duration-0"
            :disabled="!canGoOlderDay"
            title="Previous day"
            @click="goOlderDay"
          >
            <chevron-left-icon class="h-4 w-4" />
          </button>
          <button
            type="button"
            class="inline-flex items-center p-1 border border-gray-300 dark:border-gray-500 rounded-md shadow-sm text-gray-600 dark:text-gray-200 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 focus:outline-none disabled:opacity-40 disabled:cursor-default !duration-0"
            :disabled="!canGoNewerDay"
            title="Next day"
            @click="goNewerDay"
          >
            <chevron-right-icon class="h-4 w-4" />
          </button>
        </div>
      </div>

      <p
        v-if="isEmpty"
        class="px-4 sm:px-6 py-3 text-sm text-gray-500 dark:text-gray-400 border-t border-gray-200 dark:border-gray-700"
      >
        Nothing was released on this day.
      </p>

      <template v-else>
        <template v-if="dayContracts.length > 0">
          <div
            class="px-4 sm:px-6 pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 border-t border-gray-200 dark:border-gray-700"
          >
            Contracts
          </div>
          <ul class="divide-y divide-gray-200 dark:divide-gray-700">
            <li v-for="contract in dayContracts" :key="contract.uniqueKey" class="flex items-center px-4 sm:px-6 py-3">
              <base-icon
                v-tippy="{ content: eggName(contract.egg!, contract.customEggId) }"
                :icon-rel-path="eggIconPath(contract.egg!, contract.customEggId)"
                :size="64"
                class="flex-shrink-0 h-6 w-6"
              />
              <div class="ml-3 min-w-0 flex-1">
                <div class="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
                  {{ contract.name }}
                </div>
                <div class="text-xs text-gray-500 dark:text-gray-400 font-mono truncate">
                  {{ contract.id }}
                </div>
              </div>
              <span class="ml-3 flex-shrink-0 text-xs font-medium" :class="typeClasses(contract)">
                {{ typeLabel(contract) }}
              </span>
              <button
                type="button"
                class="ml-3 flex-shrink-0 inline-flex items-center px-2 py-1 border border-gray-300 dark:border-gray-500 rounded-md shadow-sm text-xs text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 !duration-0"
                :title="`Copy ${contract.name} in a Discord-ready format`"
                @click="copyContractInfoForDiscord(contract)"
              >
                {{ copiedContractKey === contract.uniqueKey ? 'Copied!' : 'Copy for Discord' }}
              </button>
            </li>
          </ul>
        </template>

        <template v-if="dayEvents.length > 0">
          <div
            class="px-4 sm:px-6 pt-3 pb-1 flex items-center justify-between border-t border-gray-200 dark:border-gray-700"
          >
            <span class="text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400"> Events </span>
            <button
              type="button"
              class="inline-flex items-center px-2 py-1 border border-gray-300 dark:border-gray-500 rounded-md shadow-sm text-xs text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 !duration-0"
              :title="`Copy the day's events in a Discord-ready format`"
              @click="copyEventsForDiscord"
            >
              {{ copiedEventsKey === selectedDayKey ? 'Copied!' : 'Copy for Discord' }}
            </button>
          </div>
          <ul class="divide-y divide-gray-200 dark:divide-gray-700">
            <li
              v-for="(event, index) in dayEvents"
              :key="`${event.id}-${index}`"
              class="px-4 sm:px-6 py-3 flex items-center"
            >
              <div class="min-w-0 flex-1">
                <div class="text-sm font-medium text-gray-900 dark:text-gray-100">
                  {{ event.message }}
                </div>
                <div class="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                  {{ eventTimeRange(event) }}
                </div>
              </div>
              <span v-if="event.ultra" class="ml-3 flex-shrink-0 text-xs font-medium text-blue-500 dark:text-blue-300">
                Ultra
              </span>
            </li>
          </ul>
        </template>
      </template>
    </div>
  </main>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, ref } from 'vue';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/vue/solid';
import copyTextToClipboard from 'copy-text-to-clipboard';
import dayjs from 'dayjs';

import {
  Contract,
  GameEvent,
  eggIconPath,
  eggName,
  events,
  formatContractForDiscord,
  formatEventsForDiscord,
  mergeEvents,
  requestLivePeriodicals,
} from '@/lib';
import BaseIcon from 'ui/components/BaseIcon.vue';
import useContractsStore from '@/stores/contracts';

export default defineComponent({
  components: {
    BaseIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
  },
  setup() {
    const contractsStore = useContractsStore();

    const now = ref(Date.now() / 1000);
    const refreshIntervalId = setInterval(() => {
      now.value = Date.now() / 1000;
    }, 60000);

    const noPing = ref(false);

    // Events and contracts are shown one day at a time. 0 is today; larger offsets go back one day.
    const liveEvents = ref<GameEvent[]>([]);
    const allEvents = computed(() => mergeEvents(events, liveEvents.value));
    const allContracts = computed(() => [...contractsStore.list]);
    const dayOffset = ref(0);
    const selectedDayStart = computed(() =>
      dayjs(now.value * 1000)
        .startOf('day')
        .subtract(dayOffset.value, 'day')
    );
    const selectedDayKey = computed(() => selectedDayStart.value.valueOf());
    const selectedDayEnd = computed(() => selectedDayStart.value.add(1, 'day'));

    const dayContracts = computed(() =>
      allContracts.value.filter(
        contract =>
          contract.offeringTime * 1000 >= selectedDayKey.value &&
          contract.offeringTime * 1000 < selectedDayEnd.value.valueOf()
      )
    );
    const dayEvents = computed(() =>
      allEvents.value.filter(
        event =>
          event.startTimestamp * 1000 >= selectedDayKey.value &&
          event.startTimestamp * 1000 < selectedDayEnd.value.valueOf()
      )
    );
    const isEmpty = computed(() => dayContracts.value.length === 0 && dayEvents.value.length === 0);

    const earliestDay = computed(() => {
      const timestamps = [
        ...allContracts.value.map(contract => contract.offeringTime),
        ...allEvents.value.map(event => event.startTimestamp),
      ];
      if (timestamps.length === 0) {
        return null;
      }
      return dayjs(Math.min(...timestamps) * 1000).startOf('day');
    });
    const canGoOlderDay = computed(() =>
      earliestDay.value ? selectedDayStart.value.isAfter(earliestDay.value, 'day') : false
    );
    const canGoNewerDay = computed(() => dayOffset.value > 0);
    const goOlderDay = () => {
      if (canGoOlderDay.value) {
        dayOffset.value++;
      }
    };
    const goNewerDay = () => {
      if (canGoNewerDay.value) {
        dayOffset.value--;
      }
    };
    const title = computed(() => (dayOffset.value === 0 ? 'Today' : selectedDayStart.value.format('dddd, MMM D')));

    const copiedContractKey = ref('');
    let copiedContractTimeout: ReturnType<typeof setTimeout> | undefined;
    const copyContractInfoForDiscord = (contract: Contract) => {
      copyTextToClipboard(formatContractForDiscord(contract, { noPing: noPing.value }));
      copiedContractKey.value = contract.uniqueKey;
      clearTimeout(copiedContractTimeout);
      copiedContractTimeout = setTimeout(() => {
        copiedContractKey.value = '';
      }, 2000);
    };

    const copiedEventsKey = ref<number | null>(null);
    let copiedEventsTimeout: ReturnType<typeof setTimeout> | undefined;
    const copyEventsForDiscord = () => {
      if (dayEvents.value.length === 0) {
        return;
      }
      copyTextToClipboard(formatEventsForDiscord(dayEvents.value, { noPing: noPing.value }));
      copiedEventsKey.value = selectedDayKey.value;
      clearTimeout(copiedEventsTimeout);
      copiedEventsTimeout = setTimeout(() => {
        copiedEventsKey.value = null;
      }, 2000);
    };

    const typeLabel = (contract: Contract) => {
      if (contract.type === 'Leggacy') {
        return contract.ccOnly ? 'Ultra Leggacy' : 'Leggacy';
      }
      return contract.ccOnly ? 'Ultra Original' : 'Original';
    };

    const typeClasses = (contract: Contract) =>
      contract.ccOnly
        ? 'text-blue-500 dark:text-blue-300'
        : contract.type === 'Original'
          ? 'text-gray-700 dark:text-yellow-200'
          : 'text-gray-500 dark:text-gray-200';

    const eventTimeRange = (event: GameEvent) => {
      const start = dayjs(event.startTimestamp * 1000);
      const end = dayjs(event.endTimestamp * 1000);
      // Events typically run for a whole day, so include dates when they span multiple days.
      const format = start.isSame(end, 'day') ? 'h:mm A' : 'MMM D, h:mm A';
      return `${start.format(format)} \u2013 ${end.format(format)}`;
    };

    // Prefer live periodicals; the bundled contract and event data above is the fallback.
    onMounted(async () => {
      const periodicals = await requestLivePeriodicals();
      if (!periodicals) {
        return;
      }
      for (const contract of periodicals.contracts) {
        contractsStore.addContract(contract);
      }
      liveEvents.value = periodicals.events;
    });

    onBeforeUnmount(() => {
      clearInterval(refreshIntervalId);
      clearTimeout(copiedContractTimeout);
      clearTimeout(copiedEventsTimeout);
    });

    return {
      title,
      canGoOlderDay,
      canGoNewerDay,
      goOlderDay,
      goNewerDay,
      noPing,
      isEmpty,
      dayContracts,
      dayEvents,
      selectedDayKey,
      copiedContractKey,
      copyContractInfoForDiscord,
      copiedEventsKey,
      copyEventsForDiscord,
      typeLabel,
      typeClasses,
      eventTimeRange,
      eggIconPath,
      eggName,
    };
  },
});
</script>
