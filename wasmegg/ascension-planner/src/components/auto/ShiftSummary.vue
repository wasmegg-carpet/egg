<template>
  <div class="bg-white rounded-xl border border-slate-100 p-2.5 sm:p-3 shadow-sm">
    <div class="grid grid-cols-2 items-center gap-y-0.5 sm:flex sm:items-center sm:justify-between mb-1.5">
      <!-- Col 1 Row 1 / Desktop left: icon + shift name -->
      <div class="flex items-center gap-2">
        <div class="w-5 h-5 rounded-md flex items-center justify-center" :class="eggTheme.bg">
          <svg class="w-3.5 h-3.5" :class="eggTheme.text" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              stroke-width="2"
              d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.675.337a4 4 0 01-2.574.338L6.5 15.1l-1.5-1.5 1.5-1.5 2.414.483a2 2 0 001.287-.169l.675-.337a8 8 0 015.147-.69l2.387.477a2 2 0 001.022.547l1.718.344a2 2 0 011.414 1.414l.344 1.718a2 2 0 01-.547 1.022l-1.5 1.5-1.5-1.5.483-2.414a2 2 0 00-.169-1.287l-.337-.675a8 8 0 00-.69-5.147l.477-2.387a2 2 0 00-.547-1.022l-1.718-.344a2 2 0 00-1.414-1.414l-1.718-.344a2 2 0 00-1.022.547l-1.5 1.5 1.5 1.5.483-2.414a2 2 0 011.287-.169l.675.337a8 8 0 01.69 5.147l-.477 2.387a2 2 0 01.547 1.022l1.718.344a2 2 0 011.414 1.414l.344 1.718a2 2 0 01-.547 1.022l-1.5 1.5z"
            />
          </svg>
        </div>
        <span class="text-[9px] font-black text-slate-500 uppercase tracking-[0.1em]">{{ title }}</span>
      </div>

      <!-- Col 2 Row 1 (mobile only): Duration, right-aligned -->
      <div class="flex justify-end items-center text-[8.5px] font-black tracking-tight text-slate-600 sm:hidden">
        <span
          v-tippy="{ content: timeTooltipContent, allowHTML: true }"
          class="cursor-help border-b border-dashed border-slate-300/50 transition-colors"
        >
          {{ formatDuration(duration) }}
        </span>
      </div>

      <!-- Col 1 Row 2 (mobile only): SE cost, left-aligned -->
      <div class="flex items-center gap-1 text-[8.5px] font-black tracking-tight text-slate-600 sm:hidden">
        <span>{{ formatNumber(cost, 3) }}</span>
        <img v-if="costType === 'SE'" :src="iconURL('egginc/egg_soul.png', 32)" class="w-3 h-3" alt="SE" />
      </div>

      <!-- Col 2 Row 2 (mobile only): Eggs delivered, right-aligned -->
      <div class="flex justify-end items-center gap-1 text-[8.5px] font-black tracking-tight text-slate-600 sm:hidden">
        <span>{{ formatNumber(totalEggsLaid, 3) }}</span>
        <span>Eggs</span>
      </div>

      <!-- Desktop only: full right-side row with dot separators (unchanged) -->
      <div class="hidden sm:flex items-center gap-2 text-[8.5px] font-black tracking-tight text-slate-600">
        <span
          v-tippy="{ content: timeTooltipContent, allowHTML: true }"
          class="cursor-help border-b border-dashed border-slate-300/50 hover:text-slate-500 hover:border-slate-400 transition-colors"
        >
          {{ formatDuration(duration) }}
        </span>
        <span class="w-1 h-1 bg-slate-400 rounded-full"></span>
        <div class="flex items-center gap-1">
          <span>{{ formatNumber(cost, 3) }}</span>
          <img v-if="costType === 'SE'" :src="iconURL('egginc/egg_soul.png', 32)" class="w-3 h-3" alt="SE" />
        </div>
        <span class="w-1 h-1 bg-slate-400 rounded-full"></span>
        <div class="flex items-center gap-1">
          <span>{{ formatNumber(totalEggsLaid, 3) }}</span>
          <span>Eggs</span>
        </div>
      </div>
    </div>

    <div v-if="summaryItems.length > 0" class="flex flex-wrap gap-1">
      <div v-for="(item, index) in summaryItems" :key="index" class="flex items-center">
        <template v-if="'isTE' in item">
          <div
            v-tippy="`+${item.gained} Truth Eggs this shift (${item.total} total, ${item.eggTotal} ${egg})`"
            class="flex items-center gap-0.5 px-1.5 py-0.5 rounded border bg-slate-50 border-slate-100 text-[8.5px] font-black tracking-tight text-slate-600"
          >
            <span>+{{ item.gained }}</span>
            <img :src="iconURL('egginc/egg_truth.png', 32)" class="w-3 h-3 object-contain" alt="Truth Egg" />
            <span>({{ item.total }} total | {{ item.eggTotal }}</span>
            <img :src="iconURL(`egginc/egg_${egg}.png`, 32)" class="w-3 h-3 object-contain" :alt="egg" />
            <span>)</span>
          </div>
        </template>
        <template v-else-if="'isHold' in item">
          <span
            v-tippy="{ content: item.tip, allowHTML: true }"
            class="cursor-help px-1.5 py-0.5 rounded border text-[8.5px] font-black tracking-tight bg-amber-50 text-amber-800 border-amber-200"
          >
            {{ item.text }}
          </span>
        </template>
        <template v-else-if="item.isPremium">
          <span class="px-1.5 py-0.5 rounded border text-[8.5px] font-black tracking-tight bg-slate-50 text-slate-600 border-slate-100">
            {{ item.text }}
          </span>
        </template>
        <template v-else-if="item.isLoadout">
          <div class="flex items-center gap-1.5 px-1.5 py-0.5 rounded border bg-slate-50 text-slate-600 border-slate-100">
            <span
              v-if="item.setNames.length"
              class="text-[8.5px] font-black tracking-tight text-slate-600 whitespace-nowrap"
            >
              {{ item.setNames.length > 1 ? `Equipped ${item.setNames.join(' + ')} Sets` : `Equipped ${item.setNames[0]} Set` }}
            </span>
            <div class="flex items-center gap-1">
              <div
                v-for="(art, artIndex) in item.artifacts"
                :key="`art-${artIndex}`"
                v-tippy="{ content: `T${art.tier}${art.rarity} ${art.name}` }"
                class="w-5 h-5 rounded flex items-center justify-center"
                :style="{ backgroundColor: rarityBg(art.rarity) }"
              >
                <img :src="iconURL(art.iconPath, 64)" class="w-4 h-4" :alt="art.name" />
              </div>
              <div
                v-for="(stone, stoneIndex) in item.stones"
                :key="`stone-${stoneIndex}`"
                v-tippy="{ content: `T${stone.tier} ${stone.name}${stone.count > 1 ? ` ×${stone.count}` : ''}` }"
                class="flex items-center gap-0.5 w-5 h-5 rounded bg-slate-50 border border-slate-100"
                :class="stone.count > 1 ? 'w-auto pl-0.5 pr-1' : 'justify-center'"
              >
                <img :src="iconURL(stone.iconPath, 64)" class="w-4 h-4 flex-shrink-0" :alt="stone.name" />
                <span v-if="stone.count > 1" class="text-[8px] leading-none font-black text-slate-600">
                  ×{{ stone.count }}
                </span>
              </div>
            </div>
          </div>
        </template>
        <template v-else-if="item.isPeakELR">
          <div class="flex items-center px-1.5 py-0.5 rounded border bg-slate-50 border-slate-100">
            <span class="text-[8.5px] font-black tracking-tight text-slate-600">
              {{ item.text }}
            </span>
          </div>
        </template>
        <template v-else>
          <div class="flex items-center gap-1 bg-slate-50 border border-slate-100 px-1.5 py-0.5 rounded">
            <span class="text-[8.5px] font-black tracking-tight text-slate-600">{{ item.name }}</span>
            <span class="text-[8.5px] font-black tracking-tight text-slate-600">{{ item.delta }}</span>
          </div>
        </template>
      </div>
    </div>
    <div v-else class="text-center py-1">
      <p class="text-[8.5px] font-black text-slate-300 uppercase tracking-widest">No purchases during this shift</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { formatNumber, formatDuration } from '@/lib/format';
import { iconURL } from 'lib';
import { rarityTint } from 'lib/planners/artifacts/display';
import { getResearchById, getResearchByTier } from '@/calculations/commonResearch';
import { getVehicleType } from '@/lib/vehicles';
import { getHabById, type HabId } from '../../lib/habs';
import { getArtifact, getStone } from '@/lib/artifacts/data';
import { countTEThresholdsPassed } from '@/lib/truthEggs';
import type { RarityCode, StoneOption } from '@/lib/artifacts/types';
import type { VirtueEgg } from '@/types';
import type { Action } from '@/types/actions/meta';
import { availabilityHolds, type HoldSummary } from '@/lib/availability/actions';

const props = defineProps<{
  title: string;
  egg: VirtueEgg;
  actions: Action[];
  duration: number;
  cost: number;
  costType: 'SE' | 'Virtue';
  startTime: number;
  endTime: number;
}>();

const formatTime = (ts: number) => {
  // `Math.round`, not a bare `new Date(...)` — see `secondsToDate`'s doc comment (lib/format.ts):
  // `ts` routinely lands a sub-microsecond residue short of a whole second.
  return new Date(Math.round(ts * 1000)).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
};

const timeTooltipContent = computed(() => {
  return `
    <div class="text-left font-sans">
      <div class="text-[10px] text-slate-300 font-bold uppercase tracking-widest mb-1 border-b border-slate-600/50 pb-1">Shift Schedule</div>
      <div class="text-xs mb-0.5"><span class="text-slate-400 mr-2">Start:</span><span class="text-white">${formatTime(props.startTime)}</span></div>
      <div class="text-xs"><span class="text-slate-400 mr-2">End:</span><span class="text-white">${formatTime(props.endTime)}</span></div>
    </div>
  `;
});

const eggThemes: Record<VirtueEgg, { bg: string; text: string }> = {
  curiosity: { bg: 'bg-amber-50', text: 'text-amber-500' },
  integrity: { bg: 'bg-blue-50', text: 'text-blue-500' },
  humility: { bg: 'bg-purple-50', text: 'text-purple-500' },
  resilience: { bg: 'bg-rose-50', text: 'text-rose-500' },
  kindness: { bg: 'bg-emerald-50', text: 'text-emerald-500' },
};

const eggTheme = computed(() => eggThemes[props.egg] || eggThemes.curiosity);

// Order the summary pills appear in, regardless of shift type. Edit this to reorder them.
const CATEGORY_ORDER = ['availability', 'loadout', 'silos', 'habs', 'vehicles', 'peakELR', 'te', 'research'] as const;
type SummaryCategory = (typeof CATEGORY_ORDER)[number];

// Pill variants; the template switches on isPremium/isLoadout/isPeakELR in that order.
type SummaryItem = { category: SummaryCategory } & (
  | { isTE: true; gained: number; total: number; eggTotal: number }
  | { isHold: true; text: string; tip: string }
  | { isPremium: true; text: string }
  | {
      isPremium?: false;
      isLoadout: true;
      setNames: string[];
      artifacts: { iconPath: string; tier: number; rarity: RarityCode; name: string }[];
      stones: { iconPath: string; tier: number; name: string; count: number }[];
    }
  | { isPremium?: false; isLoadout?: false; isPeakELR: true; text: string }
  | { isPremium: false; isLoadout?: false; isPeakELR?: false; name: string; delta: string }
);

// eggsLaid/peakELR ride along on a shift's first action, whatever its type (see ascension.ts).
function payloadEggsLaid(action: Action): number | undefined {
  return 'eggsLaid' in action.payload ? action.payload.eggsLaid : undefined;
}

function payloadPeakELR(action: Action): number | undefined {
  return 'peakELR' in action.payload ? action.payload.peakELR : undefined;
}

// Rarity background tint, shared with ArtifactSelector.vue.
const rarityBg = (rarityCode: string) => rarityTint(rarityCode, '#F1F5F9'); // slate-100 for commons

const totalEggsLaid = computed(() => {
  for (const action of props.actions) {
    const eggsLaid = payloadEggsLaid(action);
    if (eggsLaid !== undefined) return eggsLaid;
  }
  return 0;
});

const summaryItems = computed(() => {
  const finalResearch: Record<string, number> = {};
  const startResearch: Record<string, number> = {};
  const modifiedResearchIds = new Set<string>();
  const modifiedTiers = new Set<number>();

  const finalVehicles: Record<number, { id: number; trainLength?: number }> = {};
  const finalHabs: Record<number, number> = {};
  let finalSiloCount = 0;
  const equippedArtifacts: {
    name: string;
    tier: number;
    rarity: RarityCode;
    iconPath: string;
    stones: { name: string; tier: number; iconPath: string }[];
  }[] = [];
  const equippedSets: string[] = [];

  // Shared by change_artifacts/update_artifact_set/equip_artifact_set below — each one replaces
  // whatever the previous artifact-related action in this shift left equipped.
  const setEquippedArtifacts = (loadout: { artifactId: string | null; stones: (string | null)[] }[]) => {
    equippedArtifacts.length = 0;
    for (const slot of loadout) {
      if (slot.artifactId) {
        const artifact = getArtifact(slot.artifactId);
        if (artifact) {
          const stones = (slot.stones || [])
            .map((s: string | null) => (s ? getStone(s) : null))
            .filter((s): s is StoneOption => s !== null);
          equippedArtifacts.push({
            name: artifact.familyName,
            tier: artifact.tier,
            rarity: artifact.rarityCode,
            iconPath: artifact.iconPath,
            stones: stones.map(s => ({ name: s.familyName, tier: s.tier, iconPath: s.iconPath })),
          });
        }
      }
    }
  };

  for (const action of props.actions) {
    if (action.type === 'buy_research') {
      const { researchId, fromLevel, toLevel } = action.payload;
if (!(researchId in startResearch)) startResearch[researchId] = fromLevel;
      finalResearch[researchId] = toLevel;
      modifiedResearchIds.add(researchId);
      const research = getResearchById(researchId);
      if (research) modifiedTiers.add(research.tier);
    } else if (action.type === 'buy_vehicle') {
      const { slotIndex, vehicleId, trainLength } = action.payload;
      finalVehicles[slotIndex] = { id: vehicleId, trainLength };
    } else if (action.type === 'buy_train_car') {
      const { slotIndex, toLength } = action.payload;
      if (finalVehicles[slotIndex]) {
        finalVehicles[slotIndex].trainLength = toLength;
      } else {
        finalVehicles[slotIndex] = { id: 11, trainLength: toLength }; // 11 is Hyperloop
      }
    } else if (action.type === 'buy_hab') {
      const { slotIndex, habId } = action.payload;
      finalHabs[slotIndex] = habId;
    } else if (action.type === 'buy_silo') {
      const { toCount } = action.payload;
      finalSiloCount = Math.max(finalSiloCount, toCount);
    } else if (action.type === 'change_artifacts') {
      const { toLoadout } = action.payload;
      // Clear previous if multiple change actions exist in one shift (unlikely but safe)
      setEquippedArtifacts(toLoadout);
    } else if (action.type === 'update_artifact_set') {
      const { newLoadout } = action.payload;
      setEquippedArtifacts(newLoadout);
    } else if (action.type === 'equip_artifact_set') {
      const setName = action.payload.setName === 'earnings' ? 'Earnings' : 'Delivery Rate';
      equippedSets.push(setName);
      // No accompanying update_artifact_set in this shift (the set's contents were already known,
      // e.g. C1 re-equipping a set computed by an earlier shift or loaded from the backup) — fall
      // back to the resulting snapshot so the set's artifacts still show, same as H1's does via its
      // own update_artifact_set action.
      if (!props.actions.some(a => a.type === 'update_artifact_set' || a.type === 'change_artifacts')) {
        setEquippedArtifacts(action.endState.artifactLoadout);
      }
    }
  }

    const items: SummaryItem[] = [];

    // --- Holds for the player's availability schedule ---
    const holds = availabilityHolds(props.actions);
    if (holds.length) {
      const seconds = holds.reduce((n, h) => n + h.seconds, 0);
      const why = (h: HoldSummary) =>
        `${formatDuration(h.seconds)}: ${h.date ? `date ${h.date}` : h.need === 'all' ? 'outside your available hours' : 'in your unavailable hours'}` +
        ` (${h.held === 'build' ? 'a purchase' : h.held === 'shift' ? 'a shift' : 'the prestige'} waited)`;
      items.push({
        category: 'availability',
        isHold: true,
        text: holds.length > 1 ? `Held ${holds.length}× for your schedule · ${formatDuration(seconds)}` : `Held for your schedule · ${formatDuration(seconds)}`,
        tip: holds.map(why).join('<br>'),
      });
    }

    // --- Peak ELR / K3 Wait ---
    const peakELR = props.actions.map(payloadPeakELR).find(v => v !== undefined);
    if (peakELR !== undefined) {
      items.push({
        category: 'peakELR',
        isPeakELR: true,
        text: `Peak Delivery Rate: ${formatNumber(peakELR * 3600, 3)}/hr`,
      });
    }
    // --- TE Earned ---
    // Thresholds passed between the shift's first and last action, so TE that the build phase's
    // deliveries cross counts too — not just the wait_for_te payloads (whose teGained uses the same
    // threshold baseline, so the two agree when a shift only waits).
    const waitTE = props.actions.reduce((sum, a) => sum + (a.type === 'wait_for_te' ? a.payload.teGained || 0 : 0), 0);
    const firstDelivered = props.actions[0]?.endState?.eggsDelivered?.[props.egg];
    const lastDelivered = props.actions[props.actions.length - 1]?.endState?.eggsDelivered?.[props.egg];
    const deliveredTE =
      firstDelivered !== undefined && lastDelivered !== undefined
        ? countTEThresholdsPassed(lastDelivered) - countTEThresholdsPassed(firstDelivered)
        : 0;
    const totalTE = Math.max(waitTE, deliveredTE);
    if (totalTE > 0) {
      // Total across all eggs once this shift ends: each egg's thresholds passed, or its claimed
      // count if higher (claimed TE isn't always backed by the plan's eggsDelivered).
      const endState = props.actions[props.actions.length - 1]?.endState;
      const eggs = Object.keys(endState?.eggsDelivered ?? {}) as VirtueEgg[];
      const eggTE = (e: VirtueEgg) =>
        Math.max(countTEThresholdsPassed(endState.eggsDelivered[e] || 0), endState.teEarned?.[e] || 0);
      const total = eggs.reduce((sum, e) => sum + eggTE(e), 0);
      items.push({ category: 'te', isTE: true, gained: totalTE, total, eggTotal: eggTE(props.egg) });
    }

  // --- Equipped Loadout (combines "Equipped X Set" with the artifact/stone icons) ---
  if (equippedArtifacts.length > 0 || equippedSets.length > 0) {
    const loadoutStoneCounts: Record<string, { iconPath: string; tier: number; name: string; count: number }> = {};
    for (const art of equippedArtifacts) {
      for (const s of art.stones) {
        const key = `${s.tier}-${s.name}`;
        if (!loadoutStoneCounts[key]) {
          loadoutStoneCounts[key] = { iconPath: s.iconPath, tier: s.tier, name: s.name, count: 0 };
        }
        loadoutStoneCounts[key].count++;
      }
    }

    items.push({
      category: 'loadout',
      isLoadout: true,
      setNames: equippedSets,
      artifacts: equippedArtifacts.map(art => ({
        iconPath: art.iconPath,
        tier: art.tier,
        rarity: art.rarity,
        name: art.name,
      })),
      stones: Object.values(loadoutStoneCounts),
    });
  }

  // --- Silos ---
  if (finalSiloCount > 0) {
    items.push({ category: 'silos', isPremium: true, text: `${finalSiloCount} Silos` });
  }

  // --- Habs ---
  // Every slot's final hab this shift, grouped by type (highest tier first) — a capped I1 can end
  // with a mix, e.g. 2 Chicken Universes plus 2 interim habs.
  const habCounts: Record<number, number> = {};
  for (const habId of Object.values(finalHabs)) {
    habCounts[habId] = (habCounts[habId] || 0) + 1;
  }

  const habIdsDesc = Object.keys(habCounts).map(Number).sort((a, b) => b - a);
  for (const habId of habIdsDesc) {
    const count = habCounts[habId];
    if (habId === 18) {
      items.push({ category: 'habs', isPremium: true, text: `Chicken Universe ${count}x` });
    } else {
      const habName = getHabById(habId as HabId)?.name || 'Hab';
      items.push({ category: 'habs', isPremium: false, name: habName, delta: `${count}x` });
    }
  }

  // --- Vehicles ---
  const vehicleCounts: Record<string, number> = {};
  for (const v of Object.values(finalVehicles)) {
    const name = getVehicleType(v.id)?.name || 'Vehicle';
    let label = name;
    if (v.id === 11 && v.trainLength) {
      label = `${name} (${v.trainLength} cars)`;
    }
    vehicleCounts[label] = (vehicleCounts[label] || 0) + 1;
  }

  for (const [label, count] of Object.entries(vehicleCounts)) {
    if (count > 1) {
      items.push({ category: 'vehicles', isPremium: false, name: label, delta: `${count}x` });
    } else {
      items.push({ category: 'vehicles', isPremium: false, name: 'Vehicle', delta: label });
    }
  }

  // --- Research ---
  if (modifiedResearchIds.size > 0) {
    const maxedTiers: number[] = [];
    const handledResearchIds = new Set<string>();
    const researchByTierMap = getResearchByTier();

    const sortedModifiedTiers = Array.from(modifiedTiers).sort((a, b) => a - b);
    for (const tier of sortedModifiedTiers) {
      const tierResearches = researchByTierMap.get(tier) || [];
      const isTierMaxed = tierResearches.every(r => (finalResearch[r.id] || 0) >= r.levels);
      if (isTierMaxed) {
        maxedTiers.push(tier);
        tierResearches.forEach(r => handledResearchIds.add(r.id));
      }
    }

    if (maxedTiers.length > 0) {
      let start = maxedTiers[0];
      let prev = maxedTiers[0];
      for (let i = 1; i <= maxedTiers.length; i++) {
        const curr = maxedTiers[i];
        if (curr === prev + 1) {
          prev = curr;
        } else {
          items.push({
            category: 'research',
            isPremium: true,
            text: start === prev ? `Max Tier ${start}` : `Max Tiers ${start}-${prev}`,
          });
          start = curr;
          prev = curr;
        }
      }
    }

    const remaining = Array.from(modifiedResearchIds)
      .filter(id => !handledResearchIds.has(id))
      .map(id => getResearchById(id)!)
      .sort((a, b) => a.serial_id - b.serial_id);

    for (const r of remaining) {
      const final = finalResearch[r.id] || 0;
      if (final >= r.levels) {
        items.push({ category: 'research', isPremium: false, name: `Max ${r.name}`, delta: '' });
      } else {
        items.push({
          category: 'research',
          isPremium: false,
          name: r.name,
          delta: `${startResearch[r.id] ?? 0} -> ${final}`,
        });
      }
    }
  }

  const categoryRank = new Map(CATEGORY_ORDER.map((c, i) => [c, i]));
  items.sort((a, b) => (categoryRank.get(a.category) ?? 999) - (categoryRank.get(b.category) ?? 999));

  return items;
});
</script>
