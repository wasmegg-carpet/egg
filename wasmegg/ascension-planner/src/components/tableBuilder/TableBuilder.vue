<template>
  <div class="section-premium p-4 sm:p-8 max-w-4xl mx-auto mt-4">
    <div class="flex items-center gap-4 mb-8">
      <div
        class="w-12 h-12 bg-emerald-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-emerald-200"
      >
        <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M3 10h18M3 14h18M10 4v16M14 4v16M4 4h16a1 1 0 011 1v14a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1z"
          />
        </svg>
      </div>
      <h2 class="text-xl font-black text-slate-900 uppercase tracking-tight">Table Builder</h2>
    </div>

    <StandardPermitWarning tool="Table Builder" />

    <h3 class="text-sm font-bold text-slate-800 mb-1">Delivery artifacts</h3>
    <p class="text-xs text-slate-500 mb-4">
      Choose the metronome, compass, and gusset you deliver with. The set's fourth artifact is a 3-slot stone
      holder.
    </p>
    <fieldset :disabled="store.status === 'running'" class="min-w-0 disabled:opacity-50">
      <DeliveryArtifactPicker v-model="store.deliverySelection" />
    </fieldset>

    <h3 class="text-sm font-bold text-slate-800 mt-8 mb-1">Delivery stones</h3>
    <p class="text-xs text-slate-500 mb-3">
      Tachyon and quantum stones set the delivery rate. Store tables are built on perfect ones, 12 T4 of each. Build on
      your save's best 12 of each for a table of your own; lunar and shell stones stay perfect, since Chain Finder
      already reads weaker earnings gear as a lower start TE.
    </p>
    <fieldset :disabled="store.status === 'running'" class="min-w-0 disabled:opacity-50 space-y-2">
      <SegmentedToggle v-model="store.stonesMode" :options="stonesModes" />
      <p v-if="store.stonesMode === 'save'" class="text-[11px]">
        <template v-if="!store.saveDeliveryStones">
          <span class="text-amber-700">
            Load your save above to use its stones; until then this builds on perfect ones.
          </span>
        </template>
        <template v-else-if="!store.deliveryStones">
          <span class="text-slate-500">
            Your save already has perfect tachyon and quantum stones: this is a perfect table.
          </span>
        </template>
        <template v-else>
          <span class="text-slate-600">
            Tachyon {{ familyStonesText(store.deliveryStones, 'tachyon') }} · Quantum
            {{ familyStonesText(store.deliveryStones, 'quantum') }}.
          </span>
          <span class="block text-amber-700">
            For your own use (a file or your cloud library): the store only takes tables built on perfect stones.
          </span>
        </template>
      </p>
    </fieldset>

    <h3 class="text-sm font-bold text-slate-800 mt-8 mb-1">Availability</h3>
    <p class="text-xs text-slate-500 mb-3">
      Build a table for your week: prestiges and build-phase buying only happen in your <b>Available</b> hours,
      and TE-phase shifts wait out your <b>Unavailable</b> ones. Paint the hours in your own time zone; the table
      stores them in Pacific time for you. Save the table to your cloud library and pick it in Chain Finder to search
      with your week. Specific dates (a vacation) aren't part of a table: set them in Chain Finder, which applies
      them when it searches.
    </p>
    <fieldset :disabled="store.status === 'running'" class="min-w-0 disabled:opacity-50">
      <label class="mb-3 flex cursor-pointer items-center gap-2">
        <input v-model="availabilityStore.enabled" type="checkbox" class="h-4 w-4 accent-emerald-600" />
        <span class="text-xs font-bold text-slate-700">Build for my schedule</span>
        <span class="text-[11px] text-slate-400">{{ store.availability ? describeSchedule({ ...availabilityStore.schedule, dates: {} }) : 'Off: always available' }}</span>
      </label>
      <AvailabilityEditor v-if="availabilityStore.enabled" v-model="availabilityStore.schedule" mode="hours" />
    </fieldset>

    <h3 class="text-sm font-bold text-slate-800 mt-8 mb-1">Lookup table</h3>
    <p class="text-xs text-slate-500 mb-4">
      Simulates every hour of the week for each start TE on a maxed account with this delivery set, then downloads
      the table as a .bin file. Its earnings artifacts are always the maxed set: Chain Finder reads weaker ones as a
      lower start TE, so a table for them has to reach lower than your TE (below). A table already built for this set (the stored one, or a file) can be extended
      instead: only the start TEs it lacks are simulated.
    </p>
    <ExistingTablePanel class="mb-4" />
    <ExtendTablePanel class="mb-4" />
    <TableBuildPanel />
    <TableSummary class="mt-8" />
  </div>
</template>

<script setup lang="ts">
import DeliveryArtifactPicker from './DeliveryArtifactPicker.vue';
import TableBuildPanel from './TableBuildPanel.vue';
import ExistingTablePanel from './ExistingTablePanel.vue';
import ExtendTablePanel from './ExtendTablePanel.vue';
import TableSummary from './TableSummary.vue';
import SegmentedToggle from '@/components/chainFinder/SegmentedToggle.vue';
import { familyStonesText } from '@/buildTable/stones';
import StandardPermitWarning from '@/components/StandardPermitWarning.vue';
import { useTableBuilderStore } from '@/stores/tableBuilder';
import AvailabilityEditor from '@/components/availability/AvailabilityEditor.vue';
import { useAvailabilityStore } from '@/stores/availability';
import { describeSchedule } from '@/lib/availability/describe';

const store = useTableBuilderStore();
const availabilityStore = useAvailabilityStore();
const stonesModes: { id: 'perfect' | 'save'; label: string }[] = [
  { id: 'perfect', label: 'Perfect (12 T4)' },
  { id: 'save', label: "My save's best" },
];
</script>
