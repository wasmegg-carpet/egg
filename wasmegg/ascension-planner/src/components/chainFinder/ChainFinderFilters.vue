<template>
  <section class="rounded-xl border border-slate-200">
    <button
      type="button"
      class="flex w-full items-center gap-2 px-4 py-3 text-left"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="inline-block w-3 text-slate-400">{{ open ? '⌄' : '›' }}</span>
      <h3 class="text-sm font-bold text-slate-800">Filters</h3>
      <span
        v-if="activeCount"
        class="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-indigo-700"
        >{{ activeCount }} on</span
      >
      <span class="ml-auto truncate text-[11px] text-slate-400">{{ summary }}</span>
    </button>

    <div v-if="open" class="space-y-6 border-t border-slate-200 px-4 py-4">
      <div>
        <div class="mb-1 flex flex-wrap items-baseline gap-2">
          <h4 class="text-xs font-bold text-slate-700">Number of ascensions</h4>
          <span class="text-[11px] text-slate-400">Searches up to the highest picked; lower counts show with no new search.</span>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="n in ALL_COUNTS()"
            :key="n"
            type="button"
            class="h-8 w-9 rounded-lg text-xs font-black transition-colors"
            :class="
              counts.has(n) ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
            "
            :aria-pressed="counts.has(n)"
            :aria-label="`${n} ascension${n === 1 ? '' : 's'}`"
            @click="toggleCount(n)"
          >
            {{ n }}
          </button>
          <button type="button" class="ml-2 text-[11px] font-bold text-emerald-700 hover:underline" @click="setCounts(ALL_COUNTS())">
            All
          </button>
          <button type="button" class="text-[11px] font-bold text-slate-500 hover:underline" @click="setCounts([])">
            None
          </button>
        </div>
      </div>

      <div>
        <label class="flex cursor-pointer items-start gap-2">
          <input v-model="store.waitForEggs" type="checkbox" class="mt-0.5 h-4 w-4 accent-emerald-600" />
          <span>
            <span class="block text-xs font-bold text-slate-700">Wait for eggs before prestiging</span>
            <span class="block text-[11px] text-slate-400">
              A prestige may wait whole hours after reaching its stop when the eggs your farm lays meanwhile (or a
              better hour to start the next build) get you to the target sooner. Makes the search take longer.
            </span>
          </span>
        </label>
      </div>

      <div>
        <div class="mb-2 flex flex-wrap items-baseline gap-2">
          <h4 class="text-xs font-bold text-slate-700">Your week</h4>
          <span class="text-[11px] text-slate-400">
            Comes from the table you search with: its builds, shifts and prestiges keep to the week it was built for.
          </span>
        </div>
        <AvailabilityEditor v-if="tableWeek" :model-value="tableWeek" mode="hours" readonly />
        <p v-else class="text-[11px] text-slate-500">
          {{ store.header ? 'This table assumes you’re always available.' : 'No table loaded yet.' }}
          To have your hours kept, build a table for your week in the <b>Table Builder</b>, save it to your cloud
          library, and pick it under the search button.
        </p>
      </div>

      <div>
        <div class="mb-2 flex flex-wrap items-baseline gap-2">
          <h4 class="text-xs font-bold text-slate-700">Dates</h4>
          <span class="text-[11px] text-slate-400">
            Days you can't build on. A route never starts a build that would run into one (prestiges wait until a
            build fits), and on <b>Unavailable</b> days shifts wait too. The Auto planner uses the same dates.
          </span>
        </div>
        <label class="mb-3 flex cursor-pointer items-center gap-2">
          <input v-model="availability.enabled" type="checkbox" class="h-4 w-4 accent-emerald-600" />
          <span class="text-xs font-bold text-slate-700">Apply my dates</span>
          <span class="text-[11px] text-slate-400">{{ datesSummary }}</span>
        </label>
        <AvailabilityEditor v-model="availability.schedule" mode="dates">
          <template #dates-help>
            Pick one date, or a from and to date for a vacation. A date's level applies to the whole day, read in the
            time zone above.
          </template>
        </AvailabilityEditor>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
/** Chain Finder's filters, collapsed by default: which numbers of ascensions to show, whether
 *  prestiges may wait for eggs (stores/chainFinder.ts `ascensionCounts`, `waitForEggs`), the loaded table's
 *  week (read-only: lib/availability/SPLIT.md §3), and the player's dates (stores/availability.ts). */
import { computed, ref } from 'vue';
import AvailabilityEditor from '@/components/availability/AvailabilityEditor.vue';
import { useAvailabilityStore } from '@/stores/availability';
import { describeSchedule } from '@/lib/availability/describe';
import { WEEK_HOURS, localDateOf } from '@/lib/availability/localTime';
import { isTableAvailability, scheduleOfTableIn } from '@/buildTable/availability';
import { ALL_COUNTS, MAX_ASCENSIONS, useChainFinderStore } from '@/stores/chainFinder';

const store = useChainFinderStore();
const availability = useAvailabilityStore();
const open = ref(false);
/** The loaded table's week in the player's zone, or null for a table built for always available. */
const tableWeek = computed(() => {
  const t = store.header?.availability;
  return isTableAvailability(t) ? scheduleOfTableIn(t, availability.schedule.timezone) : null;
});
/** The player's dates from today on (earlier ones do nothing). */
const upcomingDates = computed(() => {
  const today = localDateOf(Date.now() / 1000, availability.schedule.timezone);
  return Object.fromEntries(Object.entries(availability.schedule.dates).filter(([d]) => d >= today));
});
const scheduleOn = computed(() => availability.enabled && Object.keys(upcomingDates.value).length > 0);
const datesSummary = computed(() =>
  Object.keys(upcomingDates.value).length
    ? describeSchedule({ ...availability.schedule, weekly: Array.from({ length: WEEK_HOURS }, () => 'all'), dates: upcomingDates.value })
    : 'No dates set'
);

const counts = computed(() => new Set(store.ascensionCounts));
function setCounts(list: number[]) {
  store.ascensionCounts = [...list].sort((a, b) => a - b);
}
function toggleCount(n: number) {
  setCounts(counts.value.has(n) ? store.ascensionCounts.filter(x => x !== n) : [...store.ascensionCounts, n]);
}

const countsFiltered = computed(() => store.ascensionCounts.length < MAX_ASCENSIONS);
const activeCount = computed(
  () =>
    (countsFiltered.value ? 1 : 0) +
    (store.waitForEggs ? 0 : 1) +
    (scheduleOn.value ? 1 : 0)
);
/** What's on, for the closed header. */
const summary = computed(() => {
  const bits: string[] = [];
  if (countsFiltered.value) bits.push(store.ascensionCounts.length ? `ascensions ${store.ascensionCounts.join(', ')}` : 'no ascension counts');
  if (!store.waitForEggs) bits.push('no waiting for eggs');
  if (scheduleOn.value) bits.push(datesSummary.value);
  return bits.join(' · ');
});
</script>
