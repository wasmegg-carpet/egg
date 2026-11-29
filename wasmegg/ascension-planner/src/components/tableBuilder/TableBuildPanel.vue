<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center gap-3">
      <button
        v-if="store.status !== 'running'"
        type="button"
        class="px-5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-widest bg-emerald-600 text-white hover:bg-emerald-700 shadow-lg shadow-emerald-100 transition-colors disabled:opacity-50 disabled:hover:bg-emerald-600"
        :disabled="!store.rangeValid || !store.plan.tes.length"
        @click="store.startBuild()"
      >
        {{ store.plan.keep ? 'Extend lookup table' : 'Build lookup table' }}
      </button>
      <button
        v-else
        type="button"
        class="px-5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-widest bg-white text-red-600 border border-red-200 hover:bg-red-50 transition-colors"
        @click="store.cancelBuild()"
      >
        Cancel
      </button>

      <label class="flex items-center gap-2 text-xs text-slate-600">
        Workers
        <input
          v-model.number="store.workerCount"
          type="number"
          min="1"
          :max="maxWorkers"
          class="w-16 px-2 py-1 rounded-lg border border-slate-200 text-xs disabled:bg-slate-50"
          @keydown="handleWorkersKeydown"
        />
        <span class="text-slate-400">of {{ maxWorkers }} cores</span>
      </label>

      <button
        v-if="store.siloMode"
        type="button"
        title="Defer for earnings mode is on — click to turn it off"
        :disabled="store.status === 'running'"
        class="flex-shrink-0 w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center hover:bg-indigo-100 transition-colors disabled:hover:bg-indigo-50"
        @click="store.siloMode = false"
      >
        <img :src="iconURL('egginc-extras/silo.png', 64)" class="w-5 h-5 object-contain" alt="silo" />
      </button>

      <span class="text-xs text-slate-500">Start TEs {{ rangeText }}</span>
    </div>

    <p v-if="store.preparing" class="text-xs text-slate-500">{{ store.preparing }}</p>

    <p v-if="store.status === 'running'" class="text-xs text-slate-500">
      {{
        store.keepingAwake
          ? 'Keeping the screen awake while this tab is visible.'
          : "Can't keep the screen awake: keep this tab visible, or turn off sleep while the build runs."
      }}
      Lowering workers takes effect as each one finishes its current cell.
    </p>

    <div v-if="progress" class="space-y-3">
      <div>
        <div class="flex justify-between text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">
          <span>{{ progress.cellsDone }} / {{ progress.cellsTotal }} cells</span>
          <span>{{ percent }}%</span>
        </div>
        <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div class="h-full bg-emerald-500 transition-all duration-300" :style="{ width: `${percent}%` }" />
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div class="px-3 py-2 rounded-lg bg-slate-50">
          <div class="text-[10px] text-slate-400 uppercase font-black tracking-widest">Elapsed</div>
          <div class="font-bold text-slate-700">{{ formatMs(progress.elapsedMs) }}</div>
        </div>
        <div class="px-3 py-2 rounded-lg bg-slate-50">
          <div class="text-[10px] text-slate-400 uppercase font-black tracking-widest">Remaining</div>
          <div class="font-bold text-slate-700">
            {{ store.status === 'running' && progress.etaMs != null ? `~${formatMs(progress.etaMs)}` : '—' }}
          </div>
        </div>
        <div class="px-3 py-2 rounded-lg bg-slate-50">
          <div class="text-[10px] text-slate-400 uppercase font-black tracking-widest">Workers busy</div>
          <div class="font-bold text-slate-700">{{ progress.busyWorkers }} / {{ progress.workers }}</div>
        </div>
        <div class="px-3 py-2 rounded-lg bg-slate-50">
          <div class="text-[10px] text-slate-400 uppercase font-black tracking-widest">K3 record</div>
          <div class="font-bold text-slate-700">{{ progress.k3Done ? 'Done' : 'Pending' }}</div>
        </div>
      </div>

      <div class="text-[10px] font-black uppercase tracking-widest text-slate-400">
        {{ progress.tesDone }} / {{ progress.tesTotal }} start TEs done
      </div>

      <table v-if="progress.tes.length" class="w-full text-xs">
        <thead>
          <tr class="text-[10px] text-slate-400 uppercase font-black tracking-widest text-left">
            <th class="py-1">Start TE</th>
            <th class="py-1">Hours</th>
            <th class="py-1">Reused prefix</th>
            <th class="py-1">Fresh prefix</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="te in progress.tes" :key="te.te" class="border-t border-slate-100 text-slate-700">
            <td class="py-1 font-bold">{{ te.te }}</td>
            <td class="py-1">{{ te.cellsDone }} / {{ WEEK_HOURS }}</td>
            <td class="py-1">{{ te.reused }}</td>
            <td class="py-1">{{ te.fresh }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="(store.status === 'done' || store.status === 'cancelled') && store.result"
      class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-100"
    >
      <div class="text-xs text-emerald-800">
        <div class="font-bold">{{ store.result.fileName }}</div>
        <div v-if="store.result.partial">
          Cancelled: start TE {{ store.result.from }}–{{ store.result.to }} finished. Extend this file later to build the
          rest.
        </div>
        <div>
          {{ store.result.cells }} cells, {{ formatBytes(store.result.gzipped.length) }} gzipped ({{
            formatBytes(store.result.bytes.length)
          }}
          unpacked), built in
          {{ formatMs(store.result.elapsedMs) }} · sim {{ store.result.simVersion }}
        </div>
      </div>
      <button
        type="button"
        class="px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
        @click="store.downloadResult()"
      >
        Download .bin.gz
      </button>
    </div>

    <div v-if="store.status === 'cancelled' && !store.result" class="text-xs text-slate-500">
      Build cancelled before any start TE finished, so there's no table to save.
    </div>
    <div v-if="store.status === 'error'" class="text-xs text-red-600">Build failed: {{ store.error }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { WEEK_HOURS } from '@/buildTable/cell';
import { iconURL } from 'lib';
import { isTestingEnvironment } from '@/lib/isTestingEnvironment';
import { useTableBuilderStore } from '@/stores/tableBuilder';

const store = useTableBuilderStore();

/**
 * A number input never shows a "g" (or fires input for one), so the auto-planner's Target TE trick
 * is caught on keydown here instead.
 */
function handleWorkersKeydown(e: KeyboardEvent) {
  if (e.key.toLowerCase() !== 'g' || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  if (isTestingEnvironment) store.siloMode = true;
}
const progress = computed(() => store.progress);

/** The finished table's start TEs: the kept table's outside the range asked for stay in it. */
const rangeText = computed(() => {
  const keep = store.plan.keep;
  const from = Math.min(store.lowestTE, keep?.from ?? Infinity);
  const to = Math.max(store.highestTE, keep?.to ?? -Infinity);
  return `${from}–${to}`;
});
const maxWorkers = navigator.hardwareConcurrency || 2;

/** By estimated time, not cells: the high start TEs built first are the cheap ones. */
const percent = computed(() => {
  const p = progress.value;
  if (!p) return 0;
  return p.cellsDone === p.cellsTotal ? 100 : Math.min(99, Math.floor(100 * p.fractionDone));
});

function formatBytes(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} KB`;
}

function formatMs(ms: number): string {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}
</script>
