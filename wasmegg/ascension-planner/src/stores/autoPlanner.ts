import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { AscensionSummary } from '@/auto/types';
import type { Action } from '@/types/actions/meta';
import type { AutoLoadoutInputs } from '@/auto/loadout/types';
import type { ChainHandoff } from '@/lib/chainFinder/autoPlannerHandoff';
import type { VirtueEgg } from '@/types';
import { compareProgress } from '@/auto/deadline';
import { isAlternativeKey, type AlternativeKey } from '@/auto/alternativeKeys';

export type SaleCount = 1 | 2 | 3;
export type BuildVariantKey = `${SaleCount}-sale` | `${SaleCount}-sale-tier13` | 'buy-now' | 'buy-now-tier13';
/** Every possible variant slot an ascension step can produce. Presence in a `variants` map (not a
 * separate boolean) is what signals a variant was actually computed and survived pruning. */
export type VariantKey = BuildVariantKey | 'continue' | AlternativeKey;
export interface VariantResult {
  summary: AscensionSummary;
  actions: Action[];
}

export interface ChainedAscension {
  index: number;
  /** Only keys that were actually computed/survived pruning are present. */
  variants: Partial<Record<VariantKey, VariantResult>>;
  /** Reason `variants.continue` is absent (e.g. no farm backup, start time too far out) — a reason,
   * not just a boolean, so kept as its own field rather than folded into variants' absence. */
  result3SkippedReason?: string;
  goal: {
    type: 'te' | 'date';
    te: number | null;
    date: string;
    time: string;
  };
  initialParams?: {
    startDate: string;
    startTime: string;
    teEarned: Record<string, number>;
    /** `useAvailabilityStore().activeKey` the chain was generated with ('' or absent: no schedule). */
    availability?: string;
    /** `researchInstructions` the chain was generated with (absent: off, from before it existed). */
    researchInstructions?: boolean;
  };
  /** True when this ascension was silently injected to reach 490 TE, not entered by the user. */
  forcedTarget490?: boolean;
  /** `hashLoadoutInputs` of the artifact/stone inputs this ascension was simulated with. Absent on
   * chains generated before loadout inputs existed (treated as "doesn't match"). */
  loadoutHash?: string;
  /** True once the background pass has simulated this ascension's shift-saving routes (`variants`'
   * `twoC`/`deliveryFirst`, auto/alternatives.ts), whether or not any qualified. */
  alternativesChecked?: boolean;
}

/**
 * Picks the variant to use for an ascension step: the override if it names a present variant, else
 * whichever present variant is "best" by whatever `hasEndTimeOverride` says "best" means. The single
 * shared implementation of what used to be four independently-duplicated "if override use it, else
 * pick shortest" checks.
 *
 * @param hasEndTimeOverride - True when this ascension step has a user-set end-time override
 *   active. Every surviving variant in that case was already clipped to the exact same deadline (see
 *   `runAscension`'s own `targetEndTime` doc comment) — so comparing `totalDurationSeconds` compares
 *   equal, fixed values and picks arbitrarily. "Best" instead means whichever variant got
 *   furthest by that shared deadline: highest TE, then most eggs delivered (`compareProgress`).
 */
export function pickVariant(
  variants: Partial<Record<VariantKey, VariantResult>>,
  override?: VariantKey,
  hasEndTimeOverride?: boolean
): VariantResult {
  if (override && variants[override]) return variants[override]!;
  // Shift-saving routes are only ever the player's choice (auto/alternatives.ts), never the default.
  const candidates = (Object.entries(variants) as [VariantKey, VariantResult | undefined][])
    .filter((e): e is [VariantKey, VariantResult] => !!e[1] && !isAlternativeKey(e[0]))
    .map(([, v]) => v);
  if (hasEndTimeOverride) {
    return candidates.reduce((a, b) => (compareProgress(a.summary, b.summary) >= 0 ? a : b));
  }
  return candidates.reduce((a, b) => (a.summary.totalDurationSeconds <= b.summary.totalDurationSeconds ? a : b));
}

export const useAutoPlannerStore = defineStore('autoPlanner', () => {
  const ascensionChain = ref<ChainedAscension[]>([]);
  const timezone = ref(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const startDate = ref('');
  const startTime = ref('');
  /** False = the plan starts "now": `startDate`/`startTime` are resampled to the current time on each
   * fresh Generate. True = the user picked `startDate`/`startTime`/`timezone` themselves. */
  const startTimeOverride = ref(false);
  /** Null = start from the backup's virtue progress (claimed + pending TE, partial progress toward
   * the next TE, and — for Continue — eggs laid since the last sync). Otherwise the user's own claimed
   * TE per egg, with none of those extras. Applied to the stores by `applyAutoStartingTE`. */
  const teOverride = ref<Record<VirtueEgg, number> | null>(null);
  const targetTE = ref<string>('');
  const targetEndDate = ref('');
  const targetEndTime = ref('');
  const nextGoals = ref<Record<number, { te: number | null; date: string; time: string }>>({
    0: { te: 490, date: '', time: '' },
  });

  const planVariantOverrides = ref<Record<number, VariantKey>>({});
  /** The normal build each ascension was pinned to (by the player or a Chain Finder route) when a
   * shift-saving route was selected over it: index -> that build, to compare with and go back to. */
  const replacedVariants = ref<Record<number, VariantKey>>({});
  /** Per-ascension end-time overrides: index -> unix timestamp (seconds), user-edited via
   * AscensionOverview's editable end date/time. Distinct from the scalar `targetEndDate`/
   * `targetEndTime` above, which are a single continuation-goal pair (see their own doc context in
   * PlanLibrary.vue) rather than a per-ascension map — conflating the two would mean a saved plan's
   * continuation goal and an in-session override on some other ascension index could stomp on each
   * other. Setting an override for index `i` supersedes that step's Target TE goal (see
   * `useAscensionGenerator.ts`'s `generate()`) and forces every ascension after it to be
   * recomputed, mirroring `planVariantOverrides`' own dirty-invalidation treatment there.
   */
  const endTimeOverrides = ref<Record<number, number>>({});
  const deferForEarningsMode = ref(false);
  /** C1-C3's research as instructions a player can follow rather than each level the instant it's
   *  affordable (SimulationContext.researchInstructions). On by default. */
  const researchInstructions = ref(true);
  /** Setup-form artifact/stone inputs (Virtue Progress), used by every ascension without an override.
   * Null until seeded from the backup (or from the manual planner's saved sets when there's none). */
  const loadoutInputs = ref<AutoLoadoutInputs | null>(null);
  /** What the setup form's Reset returns to: the inventory-derived default. Never persisted. */
  const defaultLoadoutInputs = ref<AutoLoadoutInputs | null>(null);
  /** Per-ascension artifact/stone overrides from Show Details: index -> inputs. Setting or removing
   * one forces that ascension and every one after it to be recomputed, like `endTimeOverrides`. */
  const loadoutOverrides = ref<Record<number, AutoLoadoutInputs>>({});
  /** `loadoutInputs` are the ones a Chain Finder route was searched with (Open in AAP), until the player
   *  edits them or the save replaces them. */
  const loadoutFromChain = ref(false);
  /** A Chain Finder route this tab was opened with (`?chain=`), waiting for AutomaticPlanner.vue to
   *  apply it and generate. */
  const pendingChain = ref<ChainHandoff | null>(null);

  function setPlan(data: {
    ascensionChain: ChainedAscension[];
    timezone: string;
    startDate: string;
    startTime: string;
    targetTE: string;
    targetEndDate?: string;
    targetEndTime?: string;
    nextGoals: Record<number, { te: number | null; date: string; time: string }>;
    planVariantOverrides?: Record<number, VariantKey>;
    endTimeOverrides?: Record<number, number>;
    loadoutInputs?: AutoLoadoutInputs | null;
    loadoutOverrides?: Record<number, AutoLoadoutInputs>;
    /** @deprecated use planVariantOverrides */
    a1ForceMode?: 'continue' | 'prestige' | null;
  }) {
    ascensionChain.value = data.ascensionChain;
    timezone.value = data.timezone;
    startDate.value = data.startDate;
    startTime.value = data.startTime;
    // A restored plan starts when and with what it was simulated with, not "now" / today's backup.
    startTimeOverride.value = true;
    const restoredTE = data.ascensionChain[0]?.initialParams?.teEarned;
    if (restoredTE) teOverride.value = { ...restoredTE } as Record<VirtueEgg, number>;
    targetTE.value = data.targetTE || '';
    targetEndDate.value = data.targetEndDate || '';
    targetEndTime.value = data.targetEndTime || '';
    nextGoals.value = data.nextGoals;
    replacedVariants.value = {};
    endTimeOverrides.value = data.endTimeOverrides || {};
    loadoutOverrides.value = data.loadoutOverrides || {};
    // An imported plan without loadout inputs keeps whatever the setup form already holds.
    if (data.loadoutInputs) loadoutInputs.value = data.loadoutInputs;
    if (data.planVariantOverrides) {
      planVariantOverrides.value = data.planVariantOverrides;
    } else if (data.a1ForceMode === 'continue') {
      planVariantOverrides.value = { 0: 'continue' };
    } else {
      planVariantOverrides.value = {};
    }
  }

  function clear() {
    ascensionChain.value = [];
    targetTE.value = '';
    targetEndDate.value = '';
    targetEndTime.value = '';
    nextGoals.value = { 0: { te: 490, date: '', time: '' } };
    planVariantOverrides.value = {};
    replacedVariants.value = {};
    endTimeOverrides.value = {};
    loadoutOverrides.value = {};
  }

  return {
    ascensionChain,
    timezone,
    startDate,
    startTime,
    startTimeOverride,
    teOverride,
    targetTE,
    targetEndDate,
    targetEndTime,
    nextGoals,
    planVariantOverrides,
    replacedVariants,
    endTimeOverrides,
    deferForEarningsMode,
    researchInstructions,
    loadoutInputs,
    loadoutFromChain,
    defaultLoadoutInputs,
    loadoutOverrides,
    pendingChain,
    setPlan,
    clear,
  };
});
