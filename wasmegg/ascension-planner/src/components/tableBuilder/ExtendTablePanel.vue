<template>
  <fieldset :disabled="store.status === 'running'" class="min-w-0 rounded-xl border border-slate-200 p-3 text-xs space-y-2 disabled:opacity-50">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label class="flex items-center gap-2 text-slate-600">
        Lowest start TE
        <input
          v-model.number="store.minTE"
          type="number"
          :min="TABLE_BUILDER_MIN_TE"
          :max="TABLE_BUILDER_TE_TO"
          class="w-16 px-2 py-1 rounded-lg border border-slate-200 text-xs"
          :class="store.minTEValid ? '' : 'border-red-300'"
        />
      </label>

      <label class="flex items-center gap-2 text-slate-600">
        Highest
        <input
          v-model.number="store.maxTE"
          type="number"
          :min="TABLE_BUILDER_MIN_TE"
          :max="TABLE_BUILDER_TE_TO"
          class="w-16 px-2 py-1 rounded-lg border border-slate-200 text-xs"
          :class="store.maxTEValid && store.rangeValid ? '' : 'border-red-300'"
        />
        <span class="text-slate-400"
          >{{ TABLE_BUILDER_MIN_TE }}–{{ TABLE_BUILDER_TE_TO }}, usually {{ TABLE_BUILDER_TE_FROM }}–{{ TABLE_BUILDER_DEFAULT_TOP }}</span
        >
      </label>

      <label v-if="store.existing && !store.uploaded" class="flex items-center gap-2 text-slate-600">
        <input v-model="store.extendStored" type="checkbox" class="rounded" />
        Extend the stored table (start TE {{ store.existing.header.from }}–{{ store.existing.header.to }})
      </label>

      <label class="flex items-center gap-2 text-slate-600">
        <span
          class="px-2 py-1 rounded-md border border-slate-200 bg-white font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >{{ store.uploaded ? 'Pick another file' : 'Extend a table file…' }}</span
        >
        <input type="file" accept=".gz,.bin" class="sr-only" @change="pick" />
      </label>
    </div>

    <p v-if="saveRow && saveRow.te >= TABLE_BUILDER_MIN_TE" :class="saveCovered ? 'text-slate-500' : 'text-amber-800'">
      <template v-if="saveRow.row < saveRow.te">
        Your save is at {{ saveRow.te }} TE. Tables are built on maxed earnings artifacts, and yours earn
        {{ saveRow.shift.toFixed(2) }} TE less, so Chain Finder reads you from start TE <strong>{{ saveRow.row }}</strong>.
      </template>
      <template v-else>Your save is at {{ saveRow.te }} TE, with maxed earnings artifacts.</template>
      <template v-if="saveCovered"> This table covers it.</template>
      <template v-else-if="saveRow.row < TABLE_BUILDER_MIN_TE">
        That's below the lowest start TE a table can have, so build from {{ TABLE_BUILDER_MIN_TE }}.
      </template>
      <template v-else>
        Set the lowest start TE to {{ saveRow.row }} or below to search from it.
        <button
          type="button"
          class="ml-1 font-bold text-emerald-700 hover:underline"
          @click="store.minTE = saveRow.row"
        >
          Use {{ saveRow.row }}
        </button>
      </template>
      Changing artifacts in Chain Finder's Artifacts &amp; stones moves this row.
    </p>

    <p v-if="!store.rangeValid" class="text-red-600">
      Start TEs must be whole numbers from {{ TABLE_BUILDER_MIN_TE }} to {{ TABLE_BUILDER_TE_TO }}, lowest no higher than
      highest.
    </p>
    <p v-else class="text-slate-500">
      Start TEs above {{ TABLE_BUILDER_DEFAULT_TOP }} are <strong>only</strong> needed for a route whose
      <strong>start</strong> TE is above {{ TABLE_BUILDER_DEFAULT_TOP }}. A route that starts at or below
      {{ TABLE_BUILDER_DEFAULT_TOP }} still plans all the way to 490 TE, since Chain Finder never stops to ascend above
      {{ TABLE_BUILDER_DEFAULT_TOP }}. No player can pass {{ TABLE_BUILDER_DEFAULT_TOP }} TE before mid-July 2027, so
      building higher before then is wasted time. Any table extends later in either direction.
    </p>

    <div v-if="store.uploaded" class="flex items-center gap-2 text-slate-700">
      <span class="font-mono-premium truncate">{{ store.uploaded.name }}</span>
      <span class="text-slate-500 shrink-0">start TE {{ store.uploaded.header.from }}–{{ store.uploaded.header.to }}</span>
      <button type="button" class="ml-auto shrink-0 font-bold text-slate-500 hover:underline" @click="store.clearFile()">
        Remove
      </button>
    </div>
    <p v-if="store.uploadError" class="text-red-600">Couldn't read that file: {{ store.uploadError }}</p>

    <template v-if="store.base">
      <div v-if="store.baseProblems.length" class="text-amber-800">
        <div class="font-bold">This table can't be extended, so the build starts from scratch:</div>
        <ul class="list-disc ml-4">
          <li v-for="p in store.baseProblems" :key="p">{{ p }}</li>
        </ul>
      </div>
      <p v-else-if="!store.plan.tes.length" class="text-emerald-700">
        It already covers start TE {{ store.lowestTE }}–{{ store.highestTE }}: nothing to build.
      </p>
      <p v-else class="text-emerald-700">{{ planText }}</p>
    </template>
  </fieldset>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
  TABLE_BUILDER_DEFAULT_TOP,
  TABLE_BUILDER_MIN_TE,
  TABLE_BUILDER_TE_FROM,
  TABLE_BUILDER_TE_TO,
  useTableBuilderStore,
} from '@/stores/tableBuilder';

const store = useTableBuilderStore();

function pick(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) void store.loadFile(file);
  // Picking the same file again (after Remove) should still fire.
  input.value = '';
}

const saveRow = computed(() => store.saveRow);
/** Whether the finished table (what's built, and any kept table) reaches down to the save's row. */
const saveCovered = computed(() => {
  const r = saveRow.value;
  if (!r || !store.rangeValid) return false;
  return Math.min(store.lowestTE, store.plan.keep?.from ?? Infinity) <= r.row;
});

/** e.g. "Keeps start TE 200–350 and builds 190–199 and 351–400 (60 start TEs)." */
const planText = computed(() => {
  const { tes, keep } = store.plan;
  if (!keep) return '';
  const below = tes.filter(te => te < keep.from);
  const above = tes.filter(te => te > keep.to);
  const range = (r: number[]) => (r.length === 1 ? `${r[0]}` : `${r[0]}–${r[r.length - 1]}`);
  const parts = [below, above].filter(r => r.length).map(range);
  return `Keeps start TE ${keep.from}–${keep.to} and builds ${parts.join(' and ')} (${tes.length} start TE${tes.length === 1 ? '' : 's'}).`;
});
</script>
