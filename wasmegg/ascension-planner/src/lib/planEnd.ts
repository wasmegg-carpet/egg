import { countTEThresholdsPassed } from '@/lib/truthEggs';
import { VIRTUE_EGGS, type Action, type VirtueEgg } from '@/types';
import { getLocalTimestampInTimezone } from 'lib/planners/events';

/** What a planned ascension leaves for the one after it. */
export interface PlanEnd {
  /** Unix seconds, to the second. */
  endTime: number;
  eggsDelivered: Record<VirtueEgg, number>;
  /** Whole TE per egg, with the plan's pending TE claimed. Progress to the next one stays in `eggsDelivered`. */
  teEarned: Record<VirtueEgg, number>;
  tankLevel: number;
  fuelAmounts: Record<VirtueEgg, number>;
  soulEggs: number;
  shiftCount: number;
}

/** The parts of a library plan's data (`exportPlanData`) this reads; any may be missing on an old plan. */
interface SavedPlan {
  actions?: Action[];
  virtueState?: { ascensionDate?: string; ascensionTime?: string; ascensionTimezone?: string };
  initialState?: { initialTankLevel?: number };
}

/** Where a saved plan ends, or null if it has no usable end: saved without results, or never finishing. */
export function readPlanEnd(data: unknown): PlanEnd | null {
  const { actions, virtueState, initialState } = (data ?? {}) as SavedPlan;
  const start = actions?.find(a => a.type === 'start_ascension')?.endState;
  const end = actions?.[actions.length - 1]?.endState;
  if (!start || !end?.eggsDelivered || !end.fuelTankAmounts) return null;
  if (!virtueState?.ascensionDate || !virtueState.ascensionTime || !virtueState.ascensionTimezone) return null;

  const startTime = getLocalTimestampInTimezone(
    virtueState.ascensionDate,
    virtueState.ascensionTime,
    virtueState.ascensionTimezone
  );
  // The same sum the footer's End Date shows. Rounded: durations carry float noise.
  const endTime = Math.round(startTime + Math.max(0, (end.lastStepTime || 0) - (start.lastStepTime || 0)));
  // A plan that waits for more than its farm can deliver can end past any date JavaScript can show.
  if (Number.isNaN(new Date(endTime * 1000).getTime())) return null;

  const perEgg = (value: (egg: VirtueEgg) => number) =>
    Object.fromEntries(VIRTUE_EGGS.map(egg => [egg, value(egg)])) as Record<VirtueEgg, number>;

  return {
    endTime,
    eggsDelivered: perEgg(egg => end.eggsDelivered[egg] || 0),
    teEarned: perEgg(egg => Math.max(end.teEarned?.[egg] || 0, countTEThresholdsPassed(end.eggsDelivered[egg] || 0))),
    tankLevel: end.tankLevel ?? initialState?.initialTankLevel ?? 0,
    fuelAmounts: perEgg(egg => end.fuelTankAmounts[egg] || 0),
    soulEggs: end.soulEggs,
    shiftCount: end.shiftCount,
  };
}
