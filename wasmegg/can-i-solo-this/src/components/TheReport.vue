<template>
  <div class="mx-4 xl:mx-0 mt-4 mb-8 text-sm">
    <div class="mb-4">
      <div class="font-serif text-base">{{ nickname }}</div>
      <div class="text-xs text-gray-500">
        Last synced to server: {{ lastSynced }}. If the numbers look out of date, force close the game once and reload.
      </div>
    </div>

    <!-- Account summary -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
      <div class="bg-gray-100 rounded p-2">
        <div class="text-xs text-gray-500">Soul eggs</div>
        <div class="font-medium break-all">{{ soulEggsWhole }}</div>
      </div>
      <div class="bg-gray-100 rounded p-2">
        <div class="text-xs text-gray-500">Eggs of Prophecy</div>
        <div class="font-medium">{{ acc.prophecyEggs }}</div>
      </div>
      <div class="bg-gray-100 rounded p-2">
        <div class="text-xs text-gray-500">Eggs of Truth</div>
        <div class="font-medium">{{ eot }}</div>
      </div>
      <div class="bg-gray-100 rounded p-2">
        <div class="text-xs text-gray-500">Earning bonus used</div>
        <div class="font-medium">{{ formatEI(ebPercent) }}%</div>
      </div>
    </div>

    <!-- Settings -->
    <div class="border rounded p-3 mb-4 space-y-3">
      <div class="font-medium">Settings</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="block">
          <span class="text-xs text-gray-500">Artifact set to use (earning bonus and egg value)</span>
          <select v-model.number="setIndex" class="mt-1 block w-full rounded border-gray-300 text-sm">
            <option v-for="(s, i) in sets" :key="i" :value="i">
              {{ s.label }}: egg value x{{ s.eggValue.toFixed(2) }}, soul +{{ s.soulBonus.toFixed(2) }}, prophecy +{{
                s.prophecyBonus.toFixed(4)
              }}
            </option>
            <option :value="-1">None / enter manually</option>
          </select>
        </label>
        <label class="block">
          <span class="text-xs text-gray-500"
            >Earning bonus override (e.g. 1.534N). Leave empty to compute it from your save.</span
          >
          <input v-model="ebOverride" type="text" class="mt-1 block w-full rounded border-gray-300 text-sm" />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500">Artifact egg value multiplier (empty = from the set)</span>
          <input v-model="eggValueOverride" type="text" class="mt-1 block w-full rounded border-gray-300 text-sm" />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500">Eggs of Truth (read from your save, change if it is wrong)</span>
          <input v-model.number="eot" type="number" min="0" class="mt-1 block w-full rounded border-gray-300 text-sm" />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500">Contract type. Puzzle Cube used: {{ cubeSource }}.</span>
          <select v-model="dayType" class="mt-1 block w-full rounded border-gray-300 text-sm">
            <option value="weekday">Normal contract (cube only: {{ (cubeDiscount * 100).toFixed(0) }}% off)</option>
            <option value="saturday">
              70%-off contract (cube stacked: {{ ((1 - (1 - cubeDiscount) * 0.3) * 100).toFixed(1) }}% off)
            </option>
            <option value="custom">Custom discount</option>
          </select>
        </label>
        <label class="block">
          <span class="text-xs text-gray-500"
            >Max population (override). Calculated: {{ formatEI(autoMaxHab) }} from 4 Chicken Universe habs, maxed hab
            research and {{ gussetNote }}. If your in-game max population is different, type it here (for example
            14.19B).</span
          >
          <input
            v-model="maxHabOverride"
            type="text"
            :placeholder="formatEI(autoMaxHab)"
            class="mt-1 block w-full rounded border-gray-300 text-sm"
          />
          <span v-if="maxHabState === 'override'" class="text-xs text-green-700">
            Using your figure: {{ formatEI(maxHab) }}.
            <a href="#" class="underline" @click.prevent="maxHabOverride = ''">Use the calculated value</a>
          </span>
          <span v-else-if="maxHabState === 'invalid'" class="text-xs text-red-700">
            Could not read that number, so the calculated {{ formatEI(autoMaxHab) }} is being used.
          </span>
        </label>
        <label v-if="dayType === 'custom'" class="block">
          <span class="text-xs text-gray-500">Custom discount (0 to 0.95)</span>
          <input
            v-model.number="customDiscount"
            type="number"
            step="0.01"
            class="mt-1 block w-full rounded border-gray-300 text-sm"
          />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500">Tachyon prisms, summed multiplier (3 tach prisms = 30)</span>
          <input
            v-model.number="prisms"
            type="number"
            min="1"
            class="mt-1 block w-full rounded border-gray-300 text-sm"
          />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500">Star target: finish research within (minutes)</span>
          <input
            v-model.number="targetMinutes"
            type="number"
            min="1"
            class="mt-1 block w-full rounded border-gray-300 text-sm"
          />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500">Eggs of Prophecy you can still earn</span>
          <input
            v-model.number="eopRemaining"
            type="number"
            min="0"
            class="mt-1 block w-full rounded border-gray-300 text-sm"
          />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500">Eggs of Prophecy earned per week</span>
          <input
            v-model.number="eopPerWeek"
            type="number"
            min="0"
            class="mt-1 block w-full rounded border-gray-300 text-sm"
          />
        </label>
        <label class="block">
          <span class="text-xs text-gray-500"
            >Soul eggs gained per prestige stack, in quadrillions (q). Enter your own; the starting value is only a
            rough estimate.</span
          >
          <input
            v-model.number="gainQ"
            type="number"
            min="0"
            step="10"
            class="mt-1 block w-full rounded border-gray-300 text-sm"
          />
        </label>
      </div>
      <div class="text-xs text-gray-500">
        Assumptions: online play, one empty contract farm, max hab {{ formatEI(maxHab) }}, no Supreme or beacon boosts,
        researches bought cheapest first. Coop column assumes teammates give +50% laying and +30% earnings. Lab Upgrade
        level {{ acc.labUpgrade }} is read from your save.
      </div>
    </div>

    <div v-if="busy" class="text-gray-500 mb-2">Calculating...</div>

    <!-- Ladder -->
    <h2 class="font-medium mt-4 mb-1">Can you solo it?</h2>
    <div class="text-xs text-gray-500 mb-2">
      Star = all 56 common researches maxed in under {{ targetMinutes }} minutes solo. "Min EB" is the earning bonus
      needed to max everything within {{ durationDays }} days.
    </div>
    <div class="overflow-x-auto">
      <table class="min-w-full text-left whitespace-nowrap">
        <thead>
          <tr class="border-b text-xs text-gray-500">
            <th class="py-1 pr-3">Egg (value)</th>
            <th class="py-1 pr-3 text-right">Min EB to max</th>
            <th class="py-1 pr-3">Clears?</th>
            <th class="py-1 pr-3 text-right">Time solo</th>
            <th class="py-1 pr-3 text-right">Time in a typical coop</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in ladder" :key="row.name" class="border-b" :class="{ 'bg-green-50': isStar(row.timeSolo) }">
            <td class="py-1 pr-3">{{ row.name }} ({{ formatEI(row.value) }})</td>
            <td class="py-1 pr-3 text-right">{{ isFinite(row.minEb) ? formatEI(row.minEb) : 'unreachable' }}</td>
            <td class="py-1 pr-3">{{ row.clears ? 'yes' : 'no' }}</td>
            <td class="py-1 pr-3 text-right">
              {{ formatDuration(row.timeSolo) }} <span v-if="isStar(row.timeSolo)">&#9733;</span>
            </td>
            <td class="py-1 pr-3 text-right">{{ formatDuration(row.timeCoop) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Planner -->
    <h2 class="font-medium mt-6 mb-1">How many Eggs of Prophecy or prestige stacks to earn the star?</h2>
    <div class="text-xs text-gray-500 mb-2">
      One Egg of Prophecy multiplies your earning bonus by about x{{ perEop.toFixed(3) }}. A prestige stack is assumed
      to add {{ gainQ }}q soul eggs (x{{ stackPercent.toFixed(2) }}% of your current soul eggs), growing slowly as your
      earning bonus grows. "Mixed" is the whole Eggs of Prophecy just under the target plus the stacks to make up the
      rest. Days include {{ eopPerWeek }} Egg(s) of Prophecy per week up to {{ eopRemaining }}.
    </div>
    <div class="overflow-x-auto">
      <table class="min-w-full text-left whitespace-nowrap">
        <thead>
          <tr class="border-b text-xs text-gray-500">
            <th class="py-1 pr-3">Egg (value)</th>
            <th class="py-1 pr-3 text-right">EB needed</th>
            <th class="py-1 pr-3 text-right">EoP only</th>
            <th class="py-1 pr-3 text-right">Stacks only</th>
            <th class="py-1 pr-3">Mixed</th>
            <th class="py-1 pr-3">Days at 1 / 2 / 3 stacks a day</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in plan" :key="row.name" class="border-b" :class="{ 'text-gray-400': row.done }">
            <td class="py-1 pr-3">{{ row.name }} ({{ formatEI(row.value) }})</td>
            <template v-if="row.done">
              <td class="py-1 pr-3 text-right">{{ formatEI(row.needEb) }}</td>
              <td colspan="3" class="py-1 pr-3">already under {{ targetMinutes }} minutes</td>
            </template>
            <template v-else>
              <td class="py-1 pr-3 text-right">{{ formatEI(row.needEb) }} (x{{ row.k.toFixed(2) }})</td>
              <td class="py-1 pr-3 text-right">{{ row.eopOnly === null ? `over ${eopRemaining}` : row.eopOnly }}</td>
              <td class="py-1 pr-3 text-right">{{ row.stacksOnly.toLocaleString() }}</td>
              <td class="py-1 pr-3">
                {{ row.mixedEop }} EoP + {{ row.mixedStacks.toLocaleString() }}
                {{ row.mixedStacks === 1 ? 'stack' : 'stacks' }}
              </td>
              <td class="py-1 pr-3">{{ row.days.map(d => (d === null ? 'never' : d)).join(' / ') }}</td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import dayjs from 'dayjs';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import { requestFirstContact } from 'lib';

import { accountFromBackup, bestCubeDiscount, bestGussetMultiplier, bestSetIndex, equippedSets } from '@/lib/account';
import { earningBonusPercent, maxHabSpace } from '@/lib/model';
import { commonResearches } from '@/lib/researchData';
import { LADDER, LadderRow, PlanRow, PlannerInputs, defaultConfig, ebForTime, ladderRow, planRow } from '@/lib/solver';
import { formatDuration, formatEI, formatWhole, parseEI } from '@/lib/units';

dayjs.extend(localizedFormat);

const props = defineProps<{ playerId: string }>();

const response = await requestFirstContact(props.playerId);
const backup = response.backup!;
const baseAcc = accountFromBackup(backup);
const sets = equippedSets(backup);
const nickname = backup.userName || props.playerId;
const lastSynced = backup.approxTime ? dayjs.unix(backup.approxTime).format('LLL') : 'unknown';
const soulEggsWhole = formatWhole(baseAcc.soulEggs);

const setIndex = ref(bestSetIndex(sets));
const ebOverride = ref('');
const eggValueOverride = ref('');
const eot = ref(baseAcc.eggsOfTruth);
const dayType = ref<'weekday' | 'saturday' | 'custom'>('weekday');
const customDiscount = ref(0.53);
const prisms = ref(40);
const targetMinutes = ref(60);
const eopRemaining = ref(50);
const eopPerWeek = ref(2);
const durationDays = 3;
const gainQ = ref(0);

const chosenSet = computed(() => (setIndex.value >= 0 ? sets[setIndex.value] : null));

const acc = computed(() => ({
  ...baseAcc,
  eggsOfTruth: eot.value,
  artSoulBonus: chosenSet.value?.soulBonus ?? 0,
  artProphBonus: chosenSet.value?.prophecyBonus ?? 0,
}));

const ebPercent = computed(() => {
  const o = ebOverride.value.trim() ? parseEI(ebOverride.value) : NaN;
  return isFinite(o) && o > 0 ? o : earningBonusPercent(acc.value);
});

const artEggValue = computed(() => {
  const o = eggValueOverride.value.trim() ? parseFloat(eggValueOverride.value) : NaN;
  return isFinite(o) && o > 0 ? o : (chosenSet.value?.eggValue ?? 1);
});

// Puzzle Cube: the one equipped in the chosen set, else the best cube owned (assumed to be put on
// for research), else no discount.
const bestOwnedCube = bestCubeDiscount(backup);
const cubeDiscount = computed(() => {
  const equipped = chosenSet.value?.cubeDiscount;
  return equipped ?? bestOwnedCube ?? 0;
});
const cubeSource = computed(() => {
  if (chosenSet.value?.cubeDiscount != null) return 'the one equipped in the chosen set';
  if (bestOwnedCube !== null) return 'none equipped, so your best owned cube is assumed';
  return 'none owned';
});

// Max population: four Chicken Universe habs, maxed hab research, best gusset owned.
const gussetMultiplier = bestGussetMultiplier(backup);
const autoMaxHab = maxHabSpace(commonResearches, gussetMultiplier);
const gussetNote = `your best Ornate Gusset x${gussetMultiplier.toFixed(2)}`;
const maxHabOverride = ref('');
// Accepts plain numbers and EI suffixes, e.g. 14.19B.
const parsedMaxHab = computed(() => (maxHabOverride.value.trim() ? parseEI(maxHabOverride.value) : NaN));
const maxHabState = computed<'auto' | 'override' | 'invalid'>(() => {
  if (!maxHabOverride.value.trim()) return 'auto';
  return isFinite(parsedMaxHab.value) && parsedMaxHab.value > 0 ? 'override' : 'invalid';
});
const maxHab = computed(() => (maxHabState.value === 'override' ? parsedMaxHab.value : autoMaxHab));

const discount = computed(() => {
  const cube = cubeDiscount.value;
  if (dayType.value === 'weekday') return cube;
  if (dayType.value === 'saturday') return 1 - (1 - cube) * 0.3;
  return customDiscount.value;
});

const perEop = computed(() => 1 + 0.05 + 0.01 * acc.value.prophecyBonus + acc.value.artProphBonus);

// Rough starting estimate for the gain of one stack (about 1,800q at 1.534N EB), scaled by EB^0.21.
// It is only a placeholder: the value that matters is the player's own measured gain.
function defaultGainQ(): number {
  return Math.round(1800 * (ebPercent.value / 1.534e30) ** 0.21);
}
gainQ.value = defaultGainQ();

const stackPercent = computed(() => (gainQ.value * 1e15 * 100) / baseAcc.soulEggs);

const ladder = ref<LadderRow[]>([]);
const plan = ref<PlanRow[]>([]);
const busy = ref(false);

function isStar(t: number | null): boolean {
  return t !== null && t <= targetMinutes.value * 60;
}

let timer: ReturnType<typeof setTimeout> | undefined;
function schedule() {
  busy.value = true;
  clearTimeout(timer);
  timer = setTimeout(recompute, 250);
}

function recompute() {
  const cfg = defaultConfig({
    discount: discount.value,
    maxHab: maxHab.value,
    prisms: prisms.value,
    artEggValue: artEggValue.value,
    durationDays,
  });
  const a = acc.value;
  const eb = ebPercent.value;
  const rows = LADDER.map(([name, value]) =>
    ladderRow(commonResearches, a, name, value, eb, cfg, { laying: 1.5, earnings: 1.3 })
  );
  ladder.value = rows;

  const p: PlannerInputs = {
    soulEggs: baseAcc.soulEggs,
    ebPercent: eb,
    perEopMultiplier: perEop.value,
    gainPerStack: gainQ.value * 1e15,
    eopRemaining: eopRemaining.value,
    eopPerWeek: eopPerWeek.value,
  };
  const targetS = targetMinutes.value * 60;
  plan.value = LADDER.filter(([, value]) => value >= 6.25 && value <= 1.5e6).map(([name, value]) => {
    const need = ebForTime(commonResearches, a, value, targetS, cfg);
    return planRow(p, name, value, need);
  });
  busy.value = false;
}

onMounted(schedule);
watch(
  [
    setIndex,
    ebOverride,
    eggValueOverride,
    eot,
    dayType,
    customDiscount,
    maxHabOverride,
    prisms,
    targetMinutes,
    eopRemaining,
    eopPerWeek,
    gainQ,
  ],
  schedule
);
</script>
