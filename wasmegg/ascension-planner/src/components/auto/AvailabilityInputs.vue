<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="space-y-0.5 px-1">
        <label class="text-[10px] font-black text-slate-500 uppercase tracking-widest">Availability</label>
        <p class="text-[11px] font-bold text-slate-400">{{ summary }}</p>
      </div>
      <div class="flex items-center gap-2">
        <label class="flex items-center gap-2 text-[11px] font-bold text-slate-600">
          <input v-model="enabled" type="checkbox" class="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500" />
          Respect my schedule
        </label>
        <button
          type="button"
          class="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-black uppercase tracking-widest rounded-xl transition-all border border-slate-200 active:scale-95 whitespace-nowrap"
          :aria-expanded="open"
          @click="open = !open"
        >
          {{ open ? 'Done' : 'Edit' }}
        </button>
      </div>
    </div>
    <div v-if="open" class="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
      <p class="mb-4 text-[11px] leading-relaxed text-slate-500">
        When you're available, the plan can do anything. In <b>shifts only</b> time it only shifts between eggs while waiting for TE
        (one tap after an alarm); build-phase buying and prestiges wait. In <b>unavailable</b> time nothing happens. Time limits
        like C1's 30 minutes count available time only.
      </p>
      <AvailabilityEditor v-model="schedule" />
    </div>
  </div>
</template>

<script setup lang="ts">
/** The Auto planner's availability section: the shared schedule (stores/availability.ts), on or off. */
import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import AvailabilityEditor from '@/components/availability/AvailabilityEditor.vue';
import { useAvailabilityStore } from '@/stores/availability';
import { describeSchedule } from '@/lib/availability/describe';

const { enabled, schedule } = storeToRefs(useAvailabilityStore());
const open = ref(false);

const summary = computed(() => {
  const what = describeSchedule(schedule.value);
  if (!enabled.value) return what === 'Always available' ? 'Off: plans assume you are always available' : `Off (${what})`;
  return what;
});
</script>
