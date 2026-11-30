<template>
  <div class="space-y-4">
    <!-- Brush and time zone -->
    <div v-if="mode !== 'dates' && !readonly" class="flex flex-wrap items-end justify-between gap-3">
      <div class="space-y-1.5">
        <span class="text-[9px] font-black text-slate-500 uppercase tracking-widest px-1">Paint hours as</span>
        <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Level to paint">
          <button
            v-for="l in LEVEL_UI"
            :key="l.level"
            type="button"
            role="radio"
            :aria-checked="brush === l.level"
            class="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors"
            :class="brush === l.level ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'"
            @click="brush = l.level"
          >
            <span class="h-3 w-3 rounded-sm" :class="l.cell" />
            {{ l.label }}
          </button>
        </div>
      </div>
      <label v-if="showTimezone" class="space-y-1.5">
        <span class="block text-[9px] font-black text-slate-500 uppercase tracking-widest px-1">Time zone</span>
        <select
          :value="model.timezone"
          class="bg-white border border-slate-200 rounded-xl pl-3 pr-8 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50 max-w-[16rem]"
          @change="setTimezone(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="tz in zones" :key="tz.value" :value="tz.value">{{ tz.label }}</option>
        </select>
      </label>
    </div>

    <!-- Presets -->
    <div v-if="mode !== 'dates' && !readonly" class="flex flex-wrap items-center gap-1.5">
      <button v-for="p in PRESETS" :key="p.label" type="button" class="preset-btn" @click="paintHours(p.hours, p.level)">
        + {{ p.label }}
      </button>
      <button v-if="restrictedHours" type="button" class="ml-1 text-[11px] font-bold text-slate-500 hover:underline" @click="clearWeek">
        Clear week
      </button>
    </div>

    <!-- Week grid -->
    <div v-if="mode !== 'dates'" class="overflow-x-auto">
      <div class="inline-grid select-none gap-px" :style="{ gridTemplateColumns: `2.25rem repeat(24, minmax(1.1rem, 1fr))` }">
        <span />
        <span
          v-for="h in 24"
          :key="`h${h}`"
          class="text-center text-[9px] font-bold text-slate-400"
          :class="(h - 1) % 3 ? 'invisible' : ''"
          >{{ hourLabel(h - 1) }}</span
        >
        <template v-for="(day, d) in DAY_LABELS" :key="day">
          <span class="pr-1 text-right text-[10px] font-black uppercase text-slate-400 leading-6">{{ day }}</span>
          <button
            v-for="h in 24"
            :key="`${d}-${h}`"
            type="button"
            class="h-6 rounded-sm transition-colors"
            style="touch-action: none"
            :class="cellClass(d * 24 + h - 1)"
            :disabled="readonly"
            :aria-label="`${day} ${hourLabel(h - 1)}: ${labelOf(model.weekly[d * 24 + h - 1])}`"
            @pointerdown="startPaint(d * 24 + h - 1, $event)"
            @pointerenter="paint(d * 24 + h - 1)"
            @keydown.enter.prevent="paintHours([d * 24 + h - 1], brush)"
            @keydown.space.prevent="paintHours([d * 24 + h - 1], brush)"
          />
        </template>
      </div>
    </div>
    <p v-if="mode !== 'dates' && readonly" class="text-[11px] text-slate-500">
      Read in {{ zoneLabel }}.
      <template v-if="restrictedHours">{{ counts.shift }} h a week shifts only, {{ counts.none }} h unavailable.</template>
      <template v-else>Available every hour.</template>
    </p>
    <p v-else-if="mode !== 'dates'" class="text-[11px] text-slate-500">
      Click or drag to paint hours with the level above, read in {{ zoneLabel }}.
      <template v-if="restrictedHours">
        {{ counts.shift }} h a week shifts only, {{ counts.none }} h unavailable.
      </template>
    </p>

    <!-- Dates -->
    <div v-if="mode !== 'hours'" class="space-y-2">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <span class="block text-[9px] font-black text-slate-500 uppercase tracking-widest px-1">Specific dates</span>
        <label v-if="showTimezone && mode === 'dates'" class="space-y-1.5">
          <span class="block text-[9px] font-black text-slate-500 uppercase tracking-widest px-1">Time zone</span>
          <select
            :value="model.timezone"
            class="bg-white border border-slate-200 rounded-xl pl-3 pr-8 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50 max-w-[16rem]"
            @change="setTimezone(($event.target as HTMLSelectElement).value)"
          >
            <option v-for="tz in zones" :key="tz.value" :value="tz.value">{{ tz.label }}</option>
          </select>
        </label>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <input
          v-model="newDate"
          type="date"
          class="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50"
          aria-label="From date"
        />
        <span class="text-[11px] font-bold text-slate-400">to</span>
        <input
          v-model="newDateTo"
          type="date"
          :min="newDate || undefined"
          class="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50"
          aria-label="To date (optional, for a range)"
        />
        <select
          v-model="newDateLevel"
          class="bg-white border border-slate-200 rounded-xl pl-3 pr-8 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50"
          aria-label="Level for the date"
        >
          <option value="shift">Shifts only</option>
          <option value="none">Unavailable</option>
        </select>
        <button type="button" class="preset-btn" :disabled="!toAdd.length" @click="addDates">
          {{ toAdd.length > 1 ? `Add ${toAdd.length} days` : 'Add date' }}
        </button>
      </div>
      <p v-if="newDate && newDateTo && !toAdd.length" class="text-[11px] font-bold text-rose-600">A range can be at most {{ MAX_RANGE_DAYS }} days.</p>
      <ul v-if="runs.length" class="flex flex-wrap gap-1.5">
        <li
          v-for="r in runs"
          :key="r.from"
          class="flex items-center gap-2 rounded-lg border border-slate-200 bg-white pl-2.5 pr-1 py-1 text-[11px] font-bold text-slate-600"
        >
          <span class="h-2.5 w-2.5 rounded-sm" :class="cellOf(r.level)" />
          {{ runLabel(r) }} · {{ labelOf(r.level) }}
          <button type="button" class="rounded px-1 text-slate-400 hover:text-slate-700" :aria-label="`Remove ${runLabel(r)}`" @click="removeRun(r)">
            ×
          </button>
        </li>
      </ul>
      <p class="text-[11px] text-slate-500">
        <slot name="dates-help">
          Pick one date, or a from and to date for a vacation. A date's level applies to the whole day, on top of its weekly hours (the stricter wins).
        </slot>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Edits an availability schedule (lib/availability/schedule.ts): a week of 24-hour rows painted with
 * one of three levels, plus whole dates. Reads no store, so any planner can mount it with v-model.
 *
 * `mode`: 'full' edits both (the Auto planner), 'hours' only the week (Table Builder), 'dates' only the dates
 * (Chain Finder). `readonly` shows the week without painting (Chain Finder showing a table's week). Dates before
 * today stay in the schedule but aren't listed: they no longer do anything.
 */
import { computed, onUnmounted, ref } from 'vue';
import { WEEK_HOURS, localDateOf } from '@/lib/availability/localTime';
import type { AvailabilitySchedule, DateLevel, Level } from '@/lib/availability/schedule';
import { dateRuns, datesBetween, MAX_RANGE_DAYS, type DateRun } from '@/lib/availability/dates';

const model = defineModel<AvailabilitySchedule>({ required: true });
const props = withDefaults(defineProps<{ showTimezone?: boolean; mode?: 'full' | 'hours' | 'dates'; readonly?: boolean }>(), {
  showTimezone: true,
  mode: 'full',
  readonly: false,
});

const LEVEL_UI: { level: Level; label: string; cell: string }[] = [
  { level: 'all', label: 'Available', cell: 'bg-slate-100 border border-slate-200' },
  { level: 'shift', label: 'Shifts only', cell: 'bg-amber-300' },
  { level: 'none', label: 'Unavailable', cell: 'bg-slate-700' },
];
const cellOf = (l: Level) => LEVEL_UI.find(x => x.level === l)!.cell;
const labelOf = (l: Level) => LEVEL_UI.find(x => x.level === l)!.label;

const brush = ref<Level>('shift');

/** Monday-first weekday names in the viewer's language (2024-01-01 was a Monday). */
const DAY_LABELS = Array.from({ length: 7 }, (_, i) =>
  new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })
);
const hourLabel = (h: number) => new Date(Date.UTC(2024, 0, 1, h)).toLocaleTimeString(undefined, { hour: 'numeric', timeZone: 'UTC' });
const dateLabel = (d: string, withYear = true) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
};
const zoneLabel = computed(() => model.value.timezone.split('/').pop()!.replace(/_/g, ' '));

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const everyDay = (hours: number[]) => range(0, 7).flatMap(d => hours.map(h => d * 24 + h));
const PRESETS: { label: string; hours: number[]; level: Level }[] = [
  { label: 'Sleep 10 PM–6 AM: shifts only', hours: everyDay([22, 23, ...range(0, 6)]), level: 'shift' },
  { label: 'Work 9–5 weekdays: unavailable', hours: range(0, 5).flatMap(d => range(9, 17).map(h => d * 24 + h)), level: 'none' },
];

const counts = computed(() => {
  const c = { all: 0, shift: 0, none: 0 };
  for (const l of model.value.weekly) c[l]++;
  return c;
});
const restrictedHours = computed(() => counts.value.all < WEEK_HOURS);

const cellClass = (i: number) => {
  const l = model.value.weekly[i];
  return l === 'all' ? 'bg-slate-100 hover:bg-slate-200' : l === 'shift' ? 'bg-amber-300 hover:bg-amber-400' : 'bg-slate-700 hover:bg-slate-800';
};

function paintHours(hours: number[], level: Level) {
  if (hours.every(h => model.value.weekly[h] === level)) return;
  const weekly = [...model.value.weekly];
  for (const h of hours) if (h >= 0 && h < WEEK_HOURS) weekly[h] = level;
  model.value = { ...model.value, weekly };
}
const clearWeek = () => paintHours(range(0, WEEK_HOURS), 'all');
const setTimezone = (timezone: string) => (model.value = { ...model.value, timezone });

/** While dragging: the level being painted. A press on a cell already at the brush's level clears it
 *  back to Available instead, so a second click undoes the first. */
let painting: Level | null = null;
function startPaint(h: number, event: PointerEvent) {
  if (props.readonly) return;
  // Touch captures the pointer to the first cell; release it so the cells dragged over get pointerenter.
  (event.target as Element).releasePointerCapture?.(event.pointerId);
  painting = model.value.weekly[h] === brush.value ? 'all' : brush.value;
  paintHours([h], painting);
}
function paint(h: number) {
  if (painting !== null) paintHours([h], painting);
}
const stopPaint = () => (painting = null);
window.addEventListener('pointerup', stopPaint);
window.addEventListener('pointercancel', stopPaint);
onUnmounted(() => {
  window.removeEventListener('pointerup', stopPaint);
  window.removeEventListener('pointercancel', stopPaint);
});

const newDate = ref('');
const newDateTo = ref('');
const newDateLevel = ref<DateLevel>('none');
/** The dates the Add button would add: the from date alone, or the whole range through the to date. */
const toAdd = computed(() => (newDate.value ? datesBetween(newDate.value, newDateTo.value || newDate.value) : []));
/** Today in the schedule's zone: runs ending before it are hidden. */
const today = computed(() => localDateOf(Date.now() / 1000, model.value.timezone));
const runs = computed(() => dateRuns(model.value.dates).filter(r => r.to >= today.value));
function addDates() {
  if (!toAdd.value.length) return;
  const next = { ...model.value.dates };
  for (const d of toAdd.value) next[d] = newDateLevel.value;
  model.value = { ...model.value, dates: next };
  newDate.value = '';
  newDateTo.value = '';
}
function removeRun(r: DateRun) {
  const next = { ...model.value.dates };
  for (const d of r.dates) delete next[d];
  model.value = { ...model.value, dates: next };
}
/** "Thu, Dec 25, 2026", or "Mon, Dec 21 – Sun, Dec 27, 2026" for a range (year once when shared). */
function runLabel(r: DateRun): string {
  if (r.from === r.to) return dateLabel(r.from);
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  return `${sameYear ? dateLabel(r.from, false) : dateLabel(r.from)} – ${dateLabel(r.to)}`;
}

const zones = computed(() => {
  let list: string[] = [];
  try {
    list = Intl.supportedValuesOf('timeZone');
  } catch {
    list = [];
  }
  if (!list.includes(model.value.timezone)) list = [model.value.timezone, ...list];
  return list
    .map(tz => {
      const parts = tz.split('/');
      const city = parts[parts.length - 1].replace(/_/g, ' ');
      const region = parts.length > 1 ? parts[0] : '';
      return { value: tz, label: region ? `${city} (${region})` : city, region };
    })
    .sort((a, b) => (a.region !== b.region ? a.region.localeCompare(b.region) : a.label.localeCompare(b.label)));
});
</script>

<style scoped>
.preset-btn {
  @apply rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50;
}
</style>
