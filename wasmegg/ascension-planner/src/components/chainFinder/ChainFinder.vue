<template>
  <div class="section-premium p-4 sm:p-8 max-w-4xl mx-auto mt-4">
    <div class="flex items-center gap-4 mb-6">
      <div
        class="w-12 h-12 bg-emerald-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-emerald-200"
      >
        <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"
          />
        </svg>
      </div>
      <h2 class="text-xl font-black text-slate-900 uppercase tracking-tight">Chain Finder</h2>
    </div>

    <StandardPermitWarning tool="Chain Finder" />

    <p class="text-xs text-slate-500 mb-6">
      Every ascension a maxed account can make was simulated ahead of time, from every TE at every hour of the week, so
      finding a route is arithmetic: it tries every stop at every TE, with up to {{ MAX_ASCENSIONS }} ascensions. Every
      prestige is a fresh build on the next whole hour (or later, when waiting for eggs gets you there sooner), on the
      best table the store has for your gear: your own, one built on the same gear, one built for your delivery set, or
      the maxed one. Weaker earnings artifacts are allowed for (the table is read lower by the Clothed TE they give up).
    </p>

    <fieldset :disabled="store.status === 'running'" class="min-w-0 space-y-6 disabled:opacity-50">
      <section>
        <h3 class="text-sm font-bold text-slate-800 mb-2">Target</h3>
        <SegmentedToggle v-model="store.mode" :options="targetModes" class="mb-3" />
        <template v-if="store.mode === 'te'">
          <label class="block text-xs text-slate-600">
            Reach
            <input
              v-model.number="store.targetTE"
              type="number"
              :min="store.startTE + 1"
              :max="MAX_TE"
              class="input-premium mx-1 w-28 text-sm font-mono-premium font-bold text-slate-900 py-2.5 px-4"
            />
            TE as soon as possible
          </label>
          <div class="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
            <span class="text-slate-400">Fastest to</span>
            <button
              type="button"
              class="rounded-lg border px-2.5 py-1 font-bold transition-colors"
              :class="targetChip(store.targetTE === MAX_TE)"
              @click="store.targetTE = MAX_TE"
            >
              {{ MAX_TE }} TE
            </button>
            <button
              v-if="store.oneDay"
              type="button"
              class="rounded-lg border px-2.5 py-1 font-bold transition-colors disabled:opacity-40"
              :class="targetChip(store.targetTE === store.oneDay.te)"
              :disabled="store.oneDay.te <= store.startTE"
              :title="
                store.oneDay.te <= store.startTE
                  ? `You're past it: from ${store.oneDay.te} TE every prestige as the sale starts is a one-day build.`
                  : ''
              "
              @click="store.targetTE = store.oneDay.te"
            >
              ⚡ 1-day build ({{ store.oneDay.te }} TE)
            </button>
          </div>
          <p v-if="store.oneDay && store.targetTE === store.oneDay.te" class="mt-2 text-[11px] text-slate-500">
            A one-day build: from {{ store.oneDay.te }} TE, a prestige as the Research Sale starts (Friday 9:00 AM
            Pacific) buys every research and vehicle before the sale ends, so the ascension runs at full delivery rate
            from the next day. {{ store.oneDay.base }} TE on perfect earnings artifacts<template
              v-if="store.oneDay.shift > 0"
              >, plus {{ store.oneDay.shift.toFixed(2) }} Clothed TE for yours</template
            ><template v-if="store.oneDay.source === 'table'">, read from the loaded table</template>.
          </p>
        </template>
        <div v-else class="text-xs text-slate-600 space-y-2">
          <div>The highest TE by</div>
          <div class="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2">
            <DateTimeZonePicker
              v-model:date="store.deadlineDate"
              v-model:time="store.deadlineTime"
              v-model:timezone="store.timezone"
            />
          </div>
        </div>
      </section>

      <section>
        <h3 class="text-sm font-bold text-slate-800 mb-2">Start</h3>
        <SegmentedToggle v-model="startMode" :options="startModes" class="mb-3" />

        <template v-if="store.fromSave">
          <div
            v-if="store.current"
            class="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-xs text-indigo-900"
          >
            <div class="flex flex-wrap items-start gap-3">
              <div class="min-w-0 grow basis-64">
                <span class="font-black">Current ascension detected:</span>
                {{ store.current.claimedTE }} TE claimed + {{ store.current.pendingTE }} pending |
                {{ formatNumber(store.current.elr * 3600) }}/hr delivery rate |
                {{ formatNumber(store.current.catchUpEggs) }} eggs laid since last sync accounted for.
              </div>
              <RefreshBackupButton />
            </div>
            <div class="mt-0.5 text-[11px] text-indigo-700/80">
              On {{ VIRTUE_EGG_NAMES[store.current.egg]
              }}<template v-if="store.current.buildStep"
                >, part-way through the build: continuing finishes it from {{ store.current.buildStep }}</template
              >.
              <template v-if="store.current.pendingTE > store.current.pendingAtBackup">
                {{ store.current.pendingAtBackup }} pending in the backup, +{{
                  store.current.pendingTE - store.current.pendingAtBackup
                }}
                from the eggs laid since.
              </template>
              <template v-if="store.current.lastSync">
                Backup from {{ showTime(store.current.lastSync) }} ({{ formatDuration(syncAge) }} ago).
              </template>
              <template v-else>No backup time in the save, so nothing was added for time since.</template>
            </div>
          </div>
          <div v-else class="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            No ascension in progress in your save ({{ store.saveTE }} TE), so every route starts with a prestige on the
            next whole hour.
            <RefreshBackupButton class="ml-2" />
          </div>
        </template>

        <div v-else class="space-y-2 text-xs text-slate-600">
          <div class="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2">
            <label class="flex cursor-pointer items-center gap-2 font-bold text-slate-700">
              <input v-model="store.hypotheticalUseDate" type="checkbox" class="h-4 w-4 accent-emerald-600" />
              Prestige on
            </label>
            <div :class="{ 'opacity-40': !store.hypotheticalUseDate }">
              <DateTimeZonePicker
                v-model:date="store.hypotheticalDate"
                v-model:time="store.hypotheticalTime"
                v-model:timezone="store.timezone"
              />
            </div>
          </div>
          <div class="flex items-center gap-2">
            <label class="flex cursor-pointer items-center gap-2 font-bold text-slate-700">
              <input v-model="store.hypotheticalUseTE" type="checkbox" class="h-4 w-4 accent-emerald-600" />
              Prestige at
            </label>
            <input
              v-model.number="hypotheticalTE"
              type="number"
              :min="store.forcedKind === 'te' ? (store.saveTE ?? 0) + 1 : store.header?.from"
              :max="store.forcedKind === 'te' ? undefined : store.header?.to"
              :disabled="!store.hypotheticalUseTE"
              class="input-premium w-28 text-sm font-mono-premium font-bold text-slate-900 py-2.5 px-4 disabled:opacity-40"
            />
            TE
          </div>
          <p class="text-[11px] text-slate-400">
            <template v-if="store.forcedKind === 'te'">
              Continues your current ascension<template v-if="store.current?.buildStep">
                (finishing its build from {{ store.current.buildStep }})</template
              >
              to {{ store.hypotheticalTE ?? '…' }} TE, however long that takes, then prestiges.
              <template v-if="store.waitForEggs">
                The prestige may wait for a better hour, but not long enough to earn the next TE.
              </template>
            </template>
            <template v-else-if="store.forcedKind === 'date'">
              <template v-if="store.current">
                Continues your current ascension<template v-if="store.current.buildStep">
                  (finishing its build from {{ store.current.buildStep }})</template
                >
                until {{ showTime(store.forcedAt) }}, then prestiges with whatever TE it has by then.
              </template>
              <template v-else>
                No ascension in progress in your save, so every route starts with a prestige at
                {{ showTime(store.forcedAt) }} from your save's {{ store.saveTE }} TE.
              </template>
              Blocked hours and dates don't move it.
            </template>
            <template v-else-if="store.hypotheticalUseDate && store.hypotheticalUseTE">
              Ignores your save: a fresh prestige on the first whole hour from then, with each egg's count exactly on
              its last threshold. Untick one to continue your save's current ascension to that TE, or until that date,
              instead.
            </template>
          </p>
        </div>
      </section>

      <!-- What the search assumes for artifacts: the save's, or edited to try others. -->
      <section class="rounded-xl border border-slate-200">
        <button
          type="button"
          class="flex w-full items-center gap-2 px-4 py-3 text-left"
          :aria-expanded="artifactsOpen"
          @click="artifactsOpen = !artifactsOpen"
        >
          <span class="inline-block w-3 text-slate-400">{{ artifactsOpen ? '⌄' : '›' }}</span>
          <h3 class="text-sm font-bold text-slate-800">Artifacts &amp; stones</h3>
          <span
            v-if="store.header && store.earningsShift > 0"
            class="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-700"
            :title="shiftTitle"
            >−{{ store.earningsShift.toFixed(2) }} CTE</span
          >
          <span class="ml-auto truncate text-[11px] text-slate-400">{{ artifactsSummary }}</span>
        </button>
        <div v-if="artifactsOpen" class="space-y-2 border-t border-slate-200 px-4 py-4">
          <p v-if="store.header && store.earningsShift > 0" class="text-[11px] text-slate-500">{{ shiftTitle }}</p>
          <AutoLoadoutEditor
            v-model="store.loadout"
            :default-value="store.defaultLoadout"
            :reset-label="store.backup ? 'Reset to inventory' : 'Reset to maxed'"
            :default-label="store.backup ? 'Inventory' : 'Maxed'"
            :earnings-families="CHAIN_FINDER_EARNINGS_FAMILIES"
            :delivery-families="DELIVERY_CORE_FAMILIES"
            :stone-holders="STONE_HOLDERS"
          />
        </div>
      </section>

      <ChainFinderFilters />
    </fieldset>

    <div class="mt-6 flex flex-wrap items-center gap-3">
      <button
        class="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-[0.15em] shadow-lg shadow-emerald-100 hover:bg-emerald-700 disabled:opacity-50"
        :disabled="store.status === 'running' || store.tableStatus === 'loading' || !!store.problem"
        @click="store.search()"
      >
        {{ store.status === 'running' ? 'Searching…' : 'Find routes' }}
      </button>
      <span v-if="store.simulatingBuild" class="text-xs text-slate-500"
        >Simulating the rest of your current build…</span
      >
      <span v-else-if="store.status === 'running' && store.progress" class="text-xs text-slate-500">
        {{ store.progress.stage === 'waits' ? 'Finding prestiges worth waiting for…' : 'Finding routes…' }}
      </span>
      <span v-else-if="store.problem" class="text-xs text-amber-700">{{ store.problem }}</span>
      <span v-else-if="store.storeStonesImperfect" class="text-xs font-bold text-red-700">
        ⚠ This store table wasn't built on perfect stones (see below)
      </span>
      <span v-else-if="store.stoneComparison" class="text-xs text-amber-700">
        Your delivery stones differ from this table's (see below)
      </span>
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
      <template v-if="store.tableStatus === 'loading'">Loading the table…</template>
      <span v-else-if="store.header" class="inline-flex flex-wrap items-center gap-1.5" :title="tableDetails">
        Table:
        <template v-if="tableDelivery.length">
          <span
            v-for="a in tableDelivery"
            :key="a.id"
            class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-bold text-slate-700"
            :style="{ backgroundColor: rarityTint(a.rarity, '#f1f5f9') }"
            :title="a.label"
          >
            <img :src="iconURL(a.iconPath, 64)" class="w-4 h-4" />T{{ a.tier }}{{ a.rarityCode }}
          </span>
        </template>
        <template v-else>{{ store.tableSource }}</template>
        <template v-if="store.header.deferForEarnings">· silo mode</template>
      </span>
      <label class="cursor-pointer font-bold text-emerald-700 hover:underline">
        Load a table file…
        <input type="file" accept=".bin,.gz" class="hidden" @change="onFile" />
      </label>
    </div>
    <CustomTablePanel />
    <p v-if="store.tableNote" class="mt-2 text-[11px] text-amber-700">{{ store.tableNote }}</p>
    <p v-for="w in store.rangeWarnings" :key="w" class="mt-2 text-[11px] text-amber-700">{{ w }}</p>

    <div
      v-if="store.tableStatus === 'ready' && store.storeStonesImperfect"
      class="mt-3 rounded-xl border-2 border-red-300 bg-red-50 p-3 text-xs text-red-800"
      role="alert"
    >
      <div class="font-black uppercase tracking-wider text-[11px]">
        ⚠ This store table wasn't built on perfect stones
      </div>
      <p class="mt-1">
        Store tables should have 12 T4 tachyon and 12 T4 quantum stones. This one has tachyon
        {{ familyStonesText(stoneTable, 'tachyon') }} and quantum {{ familyStonesText(stoneTable, 'quantum') }}, so it
        may not match what you'd expect from the store. You can still search with it; please report it.
      </p>
    </div>

    <div
      v-if="store.tableStatus === 'ready' && store.stoneComparison"
      class="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
    >
      <div class="font-bold">Your delivery stones aren't this table's, so its routes may not be realistic</div>
      <p class="mt-1">
        <template v-if="rateGap !== null">
          At the research its builds wait with, your stones give this table's delivery artifacts
          {{ formatNumber(store.stoneComparison.mineRate! * 3600) }}/hr against its
          {{ formatNumber(store.stoneComparison.tableRate! * 3600) }}/hr ({{ rateGap > 0 ? '+' : ''
          }}{{ rateGap.toFixed(1) }}%), so the routes are likely
          {{ rateGap < 0 ? 'faster than you can do' : 'slower than you can do' }}.
        </template>
        Chain Finder doesn't correct for this.
        <template v-if="store.stoneComparison.mine.tachyon[4] + store.stoneComparison.mine.quantum[4] < 24">
          A table built on your own stones (Table Builder, "My save's best") would fit.
        </template>
      </p>
      <table class="mt-2 text-[11px]">
        <thead>
          <tr class="text-left text-amber-700">
            <th class="pr-4 font-bold"></th>
            <th class="pr-4 font-bold">Your best 12</th>
            <th class="font-bold">This table</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="f in deliveryStoneFamilies" :key="f">
            <td class="pr-4 font-bold capitalize">{{ f }}</td>
            <td class="pr-4 font-mono-premium">{{ familyStonesText(store.stoneComparison.mine, f) }}</td>
            <td class="font-mono-premium">{{ familyStonesText(store.stoneComparison.table, f) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="store.tableStatus === 'ready' && store.headerWarnings.length"
      class="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
    >
      <div class="font-bold">This table's header isn't what this page expects:</div>
      <ul class="mt-1 list-disc pl-5 space-y-0.5">
        <li v-for="w in store.headerWarnings" :key="w">{{ w }}</li>
      </ul>
    </div>

    <div
      v-if="store.tableStatus === 'ready' && store.header"
      class="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600"
    >
      <div class="font-bold text-slate-800">Changes since this table</div>
      <ol v-if="store.simChanges.length || store.colleggtibleChanges.length" class="mt-1 space-y-1">
        <li v-for="c in store.simChanges" :key="c.commit">
          <span class="font-bold">{{ showTime(Date.parse(c.date) / 1000) }}</span>
          <span class="mx-1 font-mono-premium text-slate-400">{{ c.commit }}</span>
          {{ c.note }}
        </li>
        <li v-for="c in store.colleggtibleChanges" :key="c.id">{{ c.note }}</li>
      </ol>
      <p v-else class="mt-1">None: the simulator hasn't changed since this table was built.</p>
    </div>

    <p v-if="store.error" class="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
      {{ store.error }}
    </p>

    <ChainFinderResults v-if="store.answer" :answer="store.answer" class="mt-6" />
    <ChainComparison
      v-if="store.answer && store.comparison"
      :answer="store.answer"
      :comparison="store.comparison"
      class="mt-4"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import ChainFinderResults from './ChainFinderResults.vue';
import ChainComparison from './ChainComparison.vue';
import CustomTablePanel from './CustomTablePanel.vue';
import { useCustomTable } from '@/composables/useCustomTable';
import ChainFinderFilters from './ChainFinderFilters.vue';
import AutoLoadoutEditor from '@/components/auto/AutoLoadoutEditor.vue';
import { loadoutInputsEqual } from '@/auto/loadout';
import RefreshBackupButton from './RefreshBackupButton.vue';
import StandardPermitWarning from '@/components/StandardPermitWarning.vue';
import SegmentedToggle from './SegmentedToggle.vue';
import DateTimeZonePicker from 'ui/components/planners/DateTimeZonePicker.vue';
import {
  MAX_ASCENSIONS,
  MAX_TE,
  useChainFinderStore,
  type ChainFinderTargetMode,
  type StartMode,
} from '@/stores/chainFinder';
import { useInitialStateStore } from '@/stores/initialState';
import { formatDuration, formatNumber } from '@/lib/format';
import { DELIVERY_STONE_FAMILIES, familyStonesText, headerDeliveryStones } from '@/buildTable/stones';
import { iconURL } from 'lib';
import { getArtifact } from '@/lib/artifacts';
import { rarityTint } from 'lib/planners/artifacts/display';
import type { ArtifactOption } from '@/lib/artifacts/types';
import { DELIVERY_CORE_FAMILIES, deliveryCore } from '@/lib/chainFinder/tableCatalog';
import { CHAIN_FINDER_EARNINGS_FAMILIES, STONE_HOLDERS } from '@/lib/chainFinder/earningsShift';
import { VIRTUE_EGG_NAMES } from '@/types';

const store = useChainFinderStore();
const initialState = useInitialStateStore();

// The current ascension is read on opening the tab and whenever another save is loaded; its catch-up
// is worked out again when a search starts.
onMounted(() => store.detect());
watch(
  () => initialState.rawBackup,
  () => store.onSaveLoaded()
);

/** The loaded table's metronome, compass and gusset, shown as the section shows artifacts. */
const tableDelivery = computed(() =>
  deliveryCore(store.header?.delivery ?? [])
    .map(id => getArtifact(id))
    .filter((a): a is ArtifactOption => !!a)
);
/** The rest of what the table line used to say, on hover. */
const tableDetails = computed(() => {
  const h = store.header;
  if (!h) return '';
  return [
    store.tableSource,
    `start TE ${h.from}–${h.to}`,
    `simulator ${h.simVersion ?? 'unstamped'}`,
    ...(h.builtAt ? [`built ${showTime(Date.parse(h.builtAt) / 1000)}`] : []),
  ].join(' · ');
});

/** Ticks once a minute so "last sync … ago" stays current. */
/** Artifacts & stones, folded away until asked for. */
const artifactsOpen = ref(false);
/** Why the earnings shift moves the rows the search reads, with the player's start TE as the example. */
const shiftTitle = computed(() => {
  const shift = store.earningsShift;
  const te = store.startTE;
  return (
    `Tables are built on maxed earnings artifacts. Yours earn ${shift.toFixed(2)} TE less, so the table is read that ` +
    `much lower: your ${te} TE uses start TE ${Math.floor(te - shift)}'s row, and a table has to reach that low to cover you.`
  );
});

const artifactsSummary = computed(() => {
  const from = !loadoutInputsEqual(store.loadout, store.defaultLoadout)
    ? 'Edited'
    : store.backup
      ? 'From your save'
      : 'Maxed';
  return store.deliveryMatches ? from : `${from} · delivery differs from the table`;
});

const now = ref(Date.now() / 1000);
const timer = setInterval(() => (now.value = Date.now() / 1000), 60_000);
onUnmounted(() => clearInterval(timer));
const syncAge = computed(() => Math.max(0, now.value - (store.current?.lastSync ?? now.value)));

const showTime = (unix: number) =>
  new Date(unix * 1000).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: store.timezone,
  });

/** A target shortcut's look: picked, or not. */
const targetChip = (picked: boolean) =>
  picked
    ? 'border-emerald-600 bg-emerald-600 text-white'
    : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700';

const targetModes: { id: ChainFinderTargetMode; label: string }[] = [
  { id: 'te', label: 'Target TE' },
  { id: 'date', label: 'By a date' },
];
/** Right now needs a save; without one the start is hypothetical. */
const deliveryStoneFamilies = DELIVERY_STONE_FAMILIES;
/** The loaded table's tachyon and quantum (perfect when its header predates them). */
const stoneTable = computed(() => headerDeliveryStones(store.header?.stones));
/** Your stones' delivery rate against the table's, in percent; null without both. */
const rateGap = computed(() => {
  const c = store.stoneComparison;
  return c && c.mineRate !== null && c.tableRate ? (c.mineRate / c.tableRate - 1) * 100 : null;
});
const startModes = computed<{ id: StartMode; label: string; disabled?: boolean }[]>(() => [
  { id: 'now', label: 'Right now', disabled: store.saveTE === null },
  { id: 'hypothetical', label: 'Hypothetical' },
]);
const startMode = computed({
  get: () => (store.fromSave ? 'now' : 'hypothetical'),
  set: (m: StartMode) => (store.startMode = m),
});
/** The hypothetical TE, shown as the save's until one is typed. */
const hypotheticalTE = computed({
  get: () => store.hypotheticalTE ?? store.startTE,
  set: (v: number) => (store.hypotheticalTE = Number.isFinite(v) ? v : null),
});

onMounted(() => {
  if (store.tableStatus === 'idle') store.loadTable();
});

const customTable = useCustomTable();

function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // Through the custom table, which remembers the file so it can be saved to the cloud library.
  if (file) void customTable.pickFile(file);
  input.value = '';
}
</script>
