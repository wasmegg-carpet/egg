/**
 * The player's availability schedule (lib/availability), set once and read by every planner: the Auto
 * Ascension Planner now, Chain Finder and Table Builder later (PLAN.md §6-§7). Kept in this browser's
 * localStorage; a plan export carries the schedule it was made with.
 */
import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import {
  compileAvailability,
  isUnrestricted,
  normalizeSchedule,
  openSchedule,
  type AvailabilitySchedule,
  type CompiledAvailability,
} from '@/lib/availability/schedule';

const KEY = 'availabilitySchedule';

interface Saved {
  enabled: boolean;
  schedule: AvailabilitySchedule;
}

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Saved>;
      return { enabled: !!parsed.enabled, schedule: normalizeSchedule(parsed.schedule, browserZone()) };
    }
  } catch {
    // blocked or corrupt storage: start open
  }
  return { enabled: false, schedule: openSchedule(browserZone()) };
}

export const useAvailabilityStore = defineStore('availability', () => {
  const saved = load();
  /** Whether the planners respect the schedule. Off keeps the schedule but plans as if always free. */
  const enabled = ref(saved.enabled);
  const schedule = ref<AvailabilitySchedule>(saved.schedule);

  watch(
    [enabled, schedule],
    () => {
      try {
        localStorage.setItem(KEY, JSON.stringify({ enabled: enabled.value, schedule: schedule.value }));
      } catch {
        // storage blocked: the schedule lasts this visit
      }
    },
    { deep: true }
  );

  // Editing the schedule turns it on: painting a week and seeing no plan change would be a trap. Turning
  // it off afterwards sticks until the next edit.
  watch(
    schedule,
    (next, prev) => {
      if (next !== prev && !isUnrestricted(next)) enabled.value = true;
    },
    { deep: true }
  );

  /** The schedule the planners should use, or null: off, or nothing restricted. */
  const active = computed<AvailabilitySchedule | null>(() =>
    enabled.value && !isUnrestricted(schedule.value) ? schedule.value : null
  );

  /** A stable key for the active schedule (empty when none), to tell whether a plan is out of date. */
  const activeKey = computed(() => (active.value ? JSON.stringify(active.value) : ''));

  /** The active schedule compiled from `from` (unix seconds), for `SimulationContext.availability`. */
  function compiledFrom(from: number): CompiledAvailability | undefined {
    // A plain copy: the compiled schedule rides in contexts sent to workers, which can't clone proxies.
    return active.value ? compileAvailability(JSON.parse(JSON.stringify(active.value)), from - 86400) : undefined;
  }

  /** Replace the schedule (normalized) and turn it on. */
  function setSchedule(next: Partial<AvailabilitySchedule> | null | undefined) {
    schedule.value = normalizeSchedule(next, schedule.value.timezone || browserZone());
    enabled.value = true;
  }

  return { enabled, schedule, active, activeKey, compiledFrom, setSchedule };
});
