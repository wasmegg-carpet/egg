<template>
  <div class="section-premium p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div>
      <div class="text-sm font-bold text-slate-700">Start from a planned ascension</div>
      <div class="text-xs text-slate-500">
        Use a library plan's end date, TE progress, fuel tank, Soul Eggs and shift count.
      </div>
    </div>
    <button
      class="btn-premium btn-primary px-4 py-2.5 text-xs font-black uppercase tracking-widest whitespace-nowrap"
      @click="showDialog = true"
    >
      Pick Plan
    </button>

    <Teleport to="body">
      <PlanSelectionDialog
        v-if="showDialog"
        title="Start From Which Plan?"
        empty-hint="Save a plan first to start from its end"
        read-only
        :is-disabled="plan => !endOf(plan)"
        @select="handleSelect"
        @cancel="showDialog = false"
      >
        <template #details="{ plan }">
          <div class="text-xs text-slate-600 mt-1">{{ describe(endOf(plan)) }}</div>
        </template>
      </PlanSelectionDialog>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useToastStore } from 'lib/planners/stores/toast';
import PlanSelectionDialog from 'ui/components/planners/PlanSelectionDialog.vue';
import { readPlanEnd, type PlanEnd } from '@/lib/planEnd';
import type { PlanData } from '@/lib/storage/db';

const emit = defineEmits<{ select: [end: PlanEnd] }>();

const showDialog = ref(false);

// Plans are large and the list re-renders, so each one is read once.
const ends = new WeakMap<object, PlanEnd | null>();
function endOf(plan: PlanData): PlanEnd | null {
  let end = ends.get(plan);
  if (end === undefined) {
    end = readPlanEnd(plan.data);
    ends.set(plan, end);
  }
  return end;
}

function describe(end: PlanEnd | null): string {
  if (!end) return "Can't read where this plan ends";
  const date = new Date(end.endTime * 1000).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `Ends ${date} with ${Object.values(end.teEarned).reduce((sum, te) => sum + te, 0)} TE`;
}

function handleSelect(plan: PlanData) {
  const end = endOf(plan);
  showDialog.value = false;
  if (!end) return;
  emit('select', end);
  useToastStore().show(`Starting from the end of ${plan.name}`);
}
</script>
