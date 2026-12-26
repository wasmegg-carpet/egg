<template>
  <div
    v-if="sales.length > 0 || isBuyNow"
    class="mb-3.5 bg-slate-100 border border-slate-200 rounded-xl p-2 sm:p-3 space-y-2"
  >
    <div class="flex flex-wrap items-center gap-1.5">
      <h4 class="text-[9px] font-black text-slate-500 uppercase tracking-widest mr-1">Sale slack</h4>
      <span v-if="isBuyNow" class="text-[9px] font-bold text-slate-500">
        Done before the research sale, so the sale is your fallback.
      </span>
      <span
        v-for="sale in sales"
        :key="sale.end"
        v-tippy="slackTooltip(sale)"
        class="px-1.5 py-0.5 rounded border text-[9px] font-black tracking-wide"
        :class="slackClass(sale)"
      >
        {{ saleName(sale) }}:
        {{ sale.slackSeconds === null ? 'nothing to buy' : `${formatSlack(sale.slackSeconds)} to spare` }}
      </span>
      <span v-if="sales.length > 0" v-tippy="unavailableReason" class="ml-auto">
        <button
          type="button"
          class="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-slate-200/80 hover:border-indigo-200/50 rounded-lg text-[9px] font-black text-slate-500 hover:text-indigo-600 transition-colors uppercase tracking-wider shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
          :disabled="!input && !progress"
          @click="progress ? cancel() : risk ? (isOpen = !isOpen) : analyze()"
        >
          {{ buttonLabel }}
        </button>
      </span>
    </div>

    <div
      v-if="progress"
      class="h-1 bg-slate-300 rounded-full overflow-hidden"
      role="progressbar"
      aria-label="Analyzing timing risk"
    >
      <div class="h-full bg-indigo-500 transition-[width]" :style="{ width: `${progress * 100}%` }" />
    </div>
    <p v-if="error" class="text-[10px] font-bold text-rose-600">{{ error }}</p>

    <div v-if="risk && isOpen" class="space-y-3 pt-1 text-[10px] sm:text-xs text-slate-600">
      <p v-if="risk.cushionHours !== null">
        <b class="text-slate-800">Cushion:</b>
        <template v-if="risk.cushionHours >= MAX_CUSHION_HOURS">
          you can reach the final sale {{ MAX_CUSHION_HOURS / 24 }} days or more of saving behind and still get this
          delivery rate.
        </template>
        <template v-else-if="risk.cushionHours > 0">
          you can reach the final sale about {{ risk.cushionHours }} hour{{ risk.cushionHours === 1 ? '' : 's' }} of
          saving behind and still get this delivery rate.
        </template>
        <template v-else>reaching the final sale even an hour of saving behind lowers the delivery rate.</template>
      </p>

      <div v-for="sale in risk.sales" :key="sale.number" class="overflow-x-auto">
        <div class="font-black text-slate-700 mb-0.5">
          If you miss the end of {{ sale.isFinal ? 'the final sale' : `sale ${sale.number}` }}
        </div>
        <table class="w-full text-left">
          <thead class="text-[8px] sm:text-[9px] uppercase tracking-wide text-slate-500">
            <tr>
              <th class="font-black pr-3 py-0.5">You miss</th>
              <th class="font-black pr-3 py-0.5">Not bought</th>
              <th class="font-black pr-3 py-0.5">Delivery rate</th>
              <th class="font-black py-0.5">Finish</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in shownWindows(sale)" :key="String(m.hours)" class="border-t border-slate-200">
              <td class="pr-3 py-1">Last {{ m.hours }}h</td>
              <td class="pr-3 py-1">{{ missedText(m) }}</td>
              <template v-if="m.levels === 0">
                <td class="pr-3 py-1 text-slate-500">No change</td>
                <td class="py-1 text-slate-500">No change</td>
              </template>
              <td v-else-if="!m.outcome" class="py-1 text-rose-600" colspan="2">Can't finish by your end time</td>
              <template v-else>
                <td class="pr-3 py-1" :class="rateClass(m.outcome)">{{ rateText(m.outcome) }}</td>
                <td class="py-1">{{ finishText(m.outcome) }}</td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="overflow-x-auto">
        <div class="font-black text-slate-700 mb-0.5">If you start this ascension earlier or later</div>
        <table class="w-full text-left">
          <thead class="text-[8px] sm:text-[9px] uppercase tracking-wide text-slate-500">
            <tr>
              <th class="font-black pr-3 py-0.5">Start</th>
              <th class="font-black pr-3 py-0.5">Final sale slack</th>
              <th class="font-black pr-3 py-0.5">Delivery rate</th>
              <th class="font-black py-0.5" colspan="2">Finish</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in startRows" :key="row.offset" class="border-t border-slate-200">
              <td class="pr-3 py-1" :class="{ 'font-bold text-slate-800': row.offset === 0 }">
                {{ startText(row.offset) }}
              </td>
              <td v-if="row.state === 'planned'" class="pr-3 py-1">{{ slackText(finalSlack) }}</td>
              <td v-if="row.state === 'planned'" class="py-1 text-slate-500" colspan="2">Your current plan</td>
              <td v-else-if="row.state === 'pending'" class="py-1 text-slate-500" colspan="3">Calculating…</td>
              <td v-else-if="row.state === 'failed'" class="py-1 text-rose-600" colspan="3">
                Couldn't calculate this start
              </td>
              <td v-else-if="!row.result" class="py-1 text-slate-500" colspan="3">
                Not possible with this build and schedule
              </td>
              <template v-else>
                <td class="pr-3 py-1">{{ slackText(row.result.finalSlackSeconds) }}</td>
                <td class="pr-3 py-1" :class="rateClass(row.result.outcome)">{{ rateText(row.result.outcome) }}</td>
                <td class="py-1">{{ finishText(row.result.outcome) }}</td>
              </template>
              <td class="py-1 text-right">
                <button
                  v-if="row.offset in added"
                  type="button"
                  class="px-1 text-slate-500 hover:text-rose-600"
                  :aria-label="`Remove ${startText(row.offset)}`"
                  @click="removeStart(row.offset)"
                >
                  ×
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <form class="flex flex-wrap items-center gap-1.5 mt-1.5" @submit.prevent="addStart">
          <input
            v-model.number="newHours"
            type="number"
            min="0.5"
            :max="MAX_START_HOURS"
            step="0.5"
            aria-label="Hours"
            class="w-16 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50"
          />
          <span>hours</span>
          <select
            v-model="newDirection"
            aria-label="Earlier or later"
            class="bg-white border border-slate-200 rounded-lg pl-2 pr-7 py-1 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50"
          >
            <option value="earlier">earlier</option>
            <option value="later">later</option>
          </select>
          <button
            type="submit"
            :disabled="!canAdd"
            class="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-slate-200/80 rounded-lg text-[9px] font-black text-slate-500 hover:text-indigo-600 uppercase tracking-wider shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Add
          </button>
        </form>
      </div>

      <p class="text-[9px] text-slate-500">
        Assumes you update your plan after a miss. Following the old plan can do worse. Other starts use the same TE and
        the same final sale.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { Action } from '@/types/actions/meta';
import { saleSlacks, type SaleSlack } from '@/auto/saleSlack';
import type { MissedWindow, OtherStart, Outcome, SaleRisk, TimingRisk, TimingRiskInput } from '@/auto/timingRisk';
import type { TimingRiskRequest, TimingRiskResponse } from '@/workers/timingRisk.worker';
import { getResearchById } from '@/calculations/commonResearch';

/** `MAX_CUSHION_HOURS` in auto/timingRisk.ts, not imported so the simulator stays out of this component. */
const MAX_CUSHION_HOURS = 72;
/** The furthest start the player can add, in hours: most of the way to another sale. */
const MAX_START_HOURS = 144;
/** Less final-sale slack than this is worth a warning color. */
const TIGHT_SECONDS = 3 * 3600;

const props = defineProps<{
  actions: Action[];
  startTime: number;
  isBuyNow: boolean;
  /** What the analysis reruns, or null when this plan can't be analyzed. */
  input: (() => TimingRiskInput) | null;
  /** Why `input` is null. */
  unavailableReason?: string;
}>();

const sales = computed(() => (props.isBuyNow ? [] : saleSlacks(props.actions, props.startTime)));

const risk = ref<TimingRisk | null>(null);
const error = ref('');
/** Fraction done while analyzing, else null. */
const progress = ref<number | null>(null);
const isOpen = ref(true);
let worker: Worker | null = null;

const cancel = () => {
  worker?.terminate();
  worker = null;
  progress.value = null;
};

const analyze = () => {
  if (!props.input) return;
  cancel();
  error.value = '';
  isOpen.value = true;
  progress.value = 0.02;
  const current = new Worker(new URL('../../workers/timingRisk.worker.ts', import.meta.url), { type: 'module' });
  worker = current;
  current.onmessage = (event: MessageEvent<TimingRiskResponse>) => {
    const message = event.data;
    if (message.type === 'progress') {
      progress.value = message.done / message.total;
      return;
    }
    if (message.type === 'result') risk.value = message.risk;
    else if (message.type === 'error') error.value = message.message;
    cancel();
  };
  current.onerror = event => {
    error.value = event.message || 'The analysis failed.';
    cancel();
  };
  current.postMessage({ input: props.input() } satisfies TimingRiskRequest);
};

// --- Starts the player adds, each simulated in a worker of its own ---
type AddedStart = { state: 'pending' | 'done' | 'failed'; result: OtherStart['result'] };
const added = ref<Record<number, AddedStart>>({});
const startWorkers = new Map<number, Worker>();
const newHours = ref<number | ''>(6);
const newDirection = ref<'earlier' | 'later'>('earlier');

const newOffset = computed(() => Number(newHours.value) * (newDirection.value === 'earlier' ? -1 : 1));
const canAdd = computed(
  () =>
    !!props.input &&
    newOffset.value !== 0 &&
    Math.abs(newOffset.value) <= MAX_START_HOURS &&
    !startRows.value.some(row => row.offset === newOffset.value)
);

const stopStart = (offset: number) => {
  startWorkers.get(offset)?.terminate();
  startWorkers.delete(offset);
};
const removeStart = (offset: number) => {
  stopStart(offset);
  const rest = { ...added.value };
  delete rest[offset];
  added.value = rest;
};
const clearStarts = () => {
  for (const offset of [...startWorkers.keys()]) stopStart(offset);
  added.value = {};
};

const addStart = () => {
  if (!canAdd.value || !props.input) return;
  const offset = newOffset.value;
  const settle = (start: AddedStart) => {
    added.value = { ...added.value, [offset]: start };
    if (start.state !== 'pending') stopStart(offset);
  };
  settle({ state: 'pending', result: null });
  const startWorker = new Worker(new URL('../../workers/timingRisk.worker.ts', import.meta.url), { type: 'module' });
  startWorkers.set(offset, startWorker);
  startWorker.onmessage = (event: MessageEvent<TimingRiskResponse>) => {
    const message = event.data;
    settle(
      message.type === 'start' ? { state: 'done', result: message.start.result } : { state: 'failed', result: null }
    );
  };
  startWorker.onerror = () => settle({ state: 'failed', result: null });
  startWorker.postMessage({ input: props.input(), startOffset: offset } satisfies TimingRiskRequest);
};

/** The plan itself, the analysis's own starts and the player's, earliest first. */
const startRows = computed(() =>
  [
    { offset: 0, state: 'planned' as const, result: null },
    ...(risk.value?.starts ?? []).map(s => ({ ...s, state: 'done' as const })),
    ...Object.entries(added.value).map(([offset, s]) => ({ ...s, offset: Number(offset) })),
  ].sort((a, b) => a.offset - b.offset)
);

// A different build or a regenerated plan: the old numbers no longer describe it.
watch(
  () => props.actions,
  () => {
    cancel();
    clearStarts();
    risk.value = null;
    error.value = '';
  }
);
onBeforeUnmount(() => {
  cancel();
  clearStarts();
});

const buttonLabel = computed(() => {
  if (progress.value !== null) return `Cancel (${Math.round(progress.value * 100)}%)`;
  if (risk.value) return isOpen.value ? 'Hide timing risk' : 'Show timing risk';
  return 'Analyze timing risk';
});

const saleName = (sale: SaleSlack) =>
  sale.isFinal ? (sales.value.length > 1 ? 'Final sale' : 'Research sale') : `Sale ${sale.number}`;

const slackTooltip = (sale: SaleSlack) =>
  sale.isFinal
    ? 'How many hours of saving behind you can be and still afford everything in this sale, counting what is left in your bank. You still have to buy it before the sale ends. Purchases missed here lower your final delivery rate.'
    : 'How many hours of saving behind you can be and still afford everything in this sale, counting what is left in your bank. If you miss a small purchase here, you can often still reach the same final delivery rate.';

const slackClass = (sale: SaleSlack) => {
  if (!sale.isFinal || sale.slackSeconds === null) return 'bg-white text-slate-500 border-slate-200';
  return sale.slackSeconds < TIGHT_SECONDS
    ? 'bg-amber-50 text-amber-800 border-amber-200'
    : 'bg-emerald-50 text-emerald-700 border-emerald-100';
};

/** "1d 3h", "1d", "2h 5m", "45m", "under 1m". */
const formatSpan = (seconds: number) => {
  const total = Math.floor(Math.abs(seconds) / 60 + 1e-6);
  if (total < 1) return 'under 1m';
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  const parts = d > 0 ? [d && `${d}d`, h && `${h}h`] : [h && `${h}h`, m && `${m}m`];
  return parts.filter(Boolean).join(' ');
};

/** The windows worth a row: every one that misses something, and only the longest that misses nothing. */
const shownWindows = (sale: SaleRisk) =>
  sale.missed.filter((m, i) => m.levels > 0 || !(sale.missed[i + 1]?.levels === 0));

/** Slack in hours up to three days, so nearby starts can be told apart: "30h 12m". */
const formatSlack = (seconds: number) => {
  if (seconds >= 72 * 3600) return formatSpan(seconds);
  const total = Math.floor(seconds / 60 + 1e-6);
  if (total < 60) return formatSpan(seconds);
  return total % 60 ? `${Math.floor(total / 60)}h ${total % 60}m` : `${total / 60}h`;
};
const slackText = (seconds: number | null) => (seconds === null ? 'Nothing to buy' : formatSlack(seconds));
const finalSlack = computed(() => sales.value.at(-1)?.slackSeconds ?? null);
const startText = (offset: number) =>
  offset === 0 ? 'As planned' : `${Math.abs(offset)}h ${offset < 0 ? 'earlier' : 'later'}`;

const missedText = (m: MissedWindow) => {
  if (m.levels === 0) return 'Nothing';
  const levels = `${m.levels} level${m.levels === 1 ? '' : 's'}`;
  const name = m.topResearchId && (getResearchById(m.topResearchId)?.name ?? m.topResearchId);
  const text = m.levels === 1 ? `${name}` : `${levels}, including ${name}`;
  return m.unlocksTier ? `Tier ${m.unlocksTier} unlock, ${text}` : text;
};

const rateText = (o: Outcome) =>
  o.rateChange === 0 ? 'No change' : `${o.rateChange > 0 ? '+' : '−'}${Math.abs(o.rateChange * 100).toFixed(1)}%`;
const rateClass = (o: Outcome) => (o.rateChange < 0 ? 'text-rose-600 font-bold' : '');

const finishText = (o: Outcome) => {
  if (o.teFewer !== 0) return `${Math.abs(o.teFewer)} TE ${o.teFewer > 0 ? 'fewer' : 'more'}`;
  if (Math.abs(o.laterSeconds) < 60) return 'No change';
  return `${formatSpan(o.laterSeconds)} ${o.laterSeconds > 0 ? 'later' : 'sooner'}`;
};
</script>
