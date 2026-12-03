<template>
  <the-nav-bar active-entry-id="mission-planner" />

  <h1 class="mx-4 mt-4 mb-2 text-center text-lg leading-6 font-medium text-gray-900">Mission planner</h1>

  <div class="max-w-6xl w-full pb-6 mx-auto">
    <the-player-id-form :player-id="playerId" @submit="submitPlayerId" />

    <div class="mx-4 xl:mx-0">
      <div v-if="loadError" class="rounded-md bg-red-100 px-4 py-2 mb-4 text-sm text-red-800">
        <div class="font-medium">Could not load player data.</div>
        <div class="break-words">{{ loadError }}</div>
      </div>
      <div v-else-if="loading" class="text-sm text-gray-500 mb-4">Loading player data&hellip;</div>

      <div class="space-y-2">
        <div>
          <label class="block text-sm font-medium text-gray-700" for="fuelTankLevel">Fuel Tank</label>
          <select
            id="fuelTankLevel"
            v-model.number="fuelTankLevel"
            class="mt-1 block w-40 rounded-md border-gray-300 py-2 pl-3 pr-10 text-base focus:border-blue-500 focus:outline-none focus:ring-blue-500 sm:text-sm"
          >
            <option v-for="(capacity, i) in fuelTankSizes" :key="i" :value="i">
              {{ formatEIValue(capacity, { trim: true }) }}
            </option>
          </select>
        </div>

        <div class="space-y-1">
          <label class="flex items-center gap-2 text-sm text-gray-700">
            <input
              v-model="useVirtueFuels"
              type="checkbox"
              class="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            Virtue Farm
          </label>
          <label class="flex items-center gap-2 text-sm text-gray-700">
            <input
              v-model="ignoreHumility"
              type="checkbox"
              class="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            Ignore humility fuel
          </label>
          <label class="flex items-center gap-2 text-sm text-gray-700">
            <input
              v-model="countFuelingShips"
              type="checkbox"
              class="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            Count fueling ship toward mission counts (and finish its fuel)
          </label>
        </div>

        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <template v-for="(mission, i) in missions" :key="mission.missionTypeId">
            <div v-if="mission.durationType != 3" class="flex items-stretch">
              <span
                class="flex items-center whitespace-nowrap rounded-l-md border border-r-0 border-gray-300 bg-gray-50 px-3 text-sm"
                :class="durationTypeFgClass(mission.durationType)"
                :title="fuelingTitle(i)"
              >
                <span>{{ mission.name }}</span>
              </span>
              <input
                v-if="isMissionInfinite(mission)"
                type="text"
                class="block w-full min-w-0 flex-1 rounded-r-md border border-gray-300 bg-gray-100 px-3 py-1.5 text-right text-sm text-gray-500"
                value="Infinite"
                disabled
              />
              <input
                v-else
                v-model.number="counts[i]"
                type="number"
                class="block w-full min-w-0 flex-1 border border-gray-300 px-3 py-1.5 text-right text-sm tabular-nums focus:border-blue-500 focus:outline-none focus:ring-blue-500"
                min="0"
                step="1"
                placeholder="0"
              />
              <button
                v-if="!isMissionInfinite(mission)"
                type="button"
                class="rounded-r-md border border-l-0 border-gray-300 bg-white px-2 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                @click="setMaxCount(i)"
              >
                Max
              </button>
            </div>
          </template>
        </div>
        <button
          type="button"
          class="mt-2 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
          @click="clear"
        >
          Clear missions
        </button>
      </div>

      <hr class="my-6 border-gray-200" />

      <div class="tabular-nums">
        <h2 class="text-base font-semibold text-gray-900">Fuel</h2>
        <div v-if="ignoreHumility && useVirtueFuels" class="text-sm text-gray-500">
          <em>Note: Humility fuel is being ignored in the total</em>
        </div>
        <div class="mt-1">
          <template v-for="[egg, fuel] in fuels" :key="egg">
            <span v-if="fuel > 0" class="mr-2 whitespace-nowrap">
              <img :src="iconURL(eggIconPath(egg), 64)" class="relative -top-0.5 inline h-4 w-4" />
              <span>{{ formatEIValue(fuel, { trim: true }) }}</span>
            </span>
          </template>
        </div>
        <div class="mt-1">
          Total:
          <span
            :class="
              fuelTankOverCapacity ? 'text-red-500' : fuelTankPercentage >= 95 ? 'text-yellow-500' : 'text-green-500'
            "
          >
            {{ formatEIValue(totalFuel, { trim: true }) }}
          </span>
          / {{ formatEIValue(fuelTankCapacity, { trim: true }) }}
        </div>
        <div v-if="fuelTankOverCapacity" class="text-sm text-red-500 underline">
          Total fuel required exceeds tank capacity!
        </div>
        <div class="my-2 h-2 w-full overflow-hidden rounded-full bg-gray-200">
          <div
            class="h-2 rounded-full"
            :class="fuelTankOverCapacity ? 'bg-red-500' : fuelTankPercentage >= 95 ? 'bg-yellow-500' : 'bg-green-500'"
            :style="{ width: `${fuelTankPercentage}%` }"
          ></div>
        </div>
        <p class="text-sm leading-snug text-red-500">
          Note that fueling in-game is imprecise; a mission could actually take slightly more or less fuel (usually by a
          fraction of an egg) than advertised. Therefore you should always have a little surplus of each fuel when
          planning your tank. A precisely planned tank &mdash; e.g. a full 100T tank for 10 extended Henerprises &mdash;
          is pointless and will leave you disappointed.
        </p>
      </div>

      <hr class="my-6 border-gray-200" />

      <div v-if="missionBreakdown.length > 0" class="tabular-nums">
        <h2 class="mb-2 text-base font-semibold text-gray-900">Fuel breakdown by mission</h2>
        <div class="overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm">
            <thead class="bg-gray-50">
              <tr>
                <th scope="col" class="px-3 py-2 text-left font-medium text-gray-500">Mission</th>
                <th scope="col" class="px-3 py-2 text-left font-medium text-gray-500">Ships to send</th>
                <th scope="col" class="px-3 py-2 text-left font-medium text-gray-500">Fuel per mission</th>
                <th scope="col" class="px-3 py-2 text-left font-medium text-gray-500">Total fuel</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-200 bg-white">
              <tr v-for="item in missionBreakdown" :key="item.missionIndex">
                <td class="whitespace-nowrap px-3 py-2 text-left">{{ item.missionName }}</td>
                <td class="px-3 py-2 text-left">
                  {{ item.count }}
                  <span v-if="item.fuelingCount > 0" class="block text-xs text-gray-500">
                    {{ item.fuelingCount }} already fueling
                  </span>
                </td>
                <td class="px-3 py-2 text-left">
                  <template v-for="[egg, amount] in item.fuelPerMission" :key="egg">
                    <span v-if="amount > 0" class="mr-2 whitespace-nowrap">
                      <img :src="iconURL(eggIconPath(egg), 64)" class="relative -top-0.5 inline h-4 w-4" />
                      <span>{{ formatEIValue(amount, { trim: true }) }}</span>
                    </span>
                  </template>
                </td>
                <td class="px-3 py-2 text-left">
                  <template v-for="[egg, amount] in item.totalFuel" :key="egg">
                    <span v-if="amount > 0" class="mr-2 whitespace-nowrap">
                      <img :src="iconURL(eggIconPath(egg), 64)" class="relative -top-0.5 inline h-4 w-4" />
                      <span>{{ formatEIValue(amount, { trim: true }) }}</span>
                    </span>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <hr class="my-6 border-gray-200" />

      <div>
        <h2 class="mb-2 text-base font-semibold text-gray-900">Launch points</h2>
        <div class="max-w-md overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm tabular-nums">
            <thead class="bg-gray-50">
              <tr>
                <th scope="col" class="px-3 py-2 text-left font-medium text-gray-500">Spaceship</th>
                <th scope="col" class="px-3 py-2 text-left font-medium text-gray-500">LP earned</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-200 bg-white">
              <tr v-for="(ship, i) in ships" :key="i">
                <th scope="row" class="px-3 py-2 text-left font-normal">{{ spaceshipName(ship) }}</th>
                <td class="px-3 py-2 text-left">{{ launchPoints[i].toFixed(1) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>

  <the-calculator-wrapper />
</template>

<script lang="ts">
import { computed, defineComponent, ref, watch } from 'vue';

import {
  eggName,
  eggIconPath,
  spaceshipName,
  allMissionTypes as missions,
  ei,
  fuelTankSizes,
  getLocalStorage,
  setLocalStorage,
  formatEIValue,
  iconURL,
  spaceshipList as ships,
  eggList,
  getSavedPlayerID,
  savePlayerID,
  requestFirstContact,
  Mission,
  UserBackupEmptyError,
} from 'lib';
import { PlayerIdSchema } from 'lib/schema';
import TheNavBar from 'ui/components/NavBar.vue';
import ThePlayerIdForm from 'ui/components/PlayerIdForm.vue';
import TheCalculatorWrapper from 'ui/components/TheCalculatorWrapper.vue';

const FUEL_TANK_LEVEL_LOCALSTORAGE_KEY = 'fuelTankLevel';
const COUNTS_LOCALSTORAGE_KEY = 'counts';
const USE_VIRTUE_FUELS_LOCALSTORAGE_KEY = 'useVirtueFuels';
const IGNORE_HUMILITY_LOCALSTORAGE_KEY = 'ignoreHumility';
const COUNT_FUELING_SHIPS_LOCALSTORAGE_KEY = 'countFuelingShips';

export default defineComponent({
  components: {
    TheNavBar,
    ThePlayerIdForm,
    TheCalculatorWrapper,
  },
  setup() {
    const fuelTankLevel = ref(loadFuelTankLevel());
    watch(fuelTankLevel, () => {
      setLocalStorage(FUEL_TANK_LEVEL_LOCALSTORAGE_KEY, fuelTankLevel.value);
    });
    const fuelTankCapacity = computed(() => fuelTankSizes[fuelTankLevel.value]);

    const useVirtueFuels = ref(getLocalStorage(USE_VIRTUE_FUELS_LOCALSTORAGE_KEY) !== 'false');
    watch(useVirtueFuels, () => {
      setLocalStorage(USE_VIRTUE_FUELS_LOCALSTORAGE_KEY, useVirtueFuels.value.toString());
    });

    const ignoreHumility = ref(getLocalStorage(IGNORE_HUMILITY_LOCALSTORAGE_KEY) !== 'false');
    watch(ignoreHumility, () => {
      setLocalStorage(IGNORE_HUMILITY_LOCALSTORAGE_KEY, ignoreHumility.value.toString());
    });

    const countFuelingShips = ref(getLocalStorage(COUNT_FUELING_SHIPS_LOCALSTORAGE_KEY) === 'true');
    watch(countFuelingShips, () => {
      setLocalStorage(COUNT_FUELING_SHIPS_LOCALSTORAGE_KEY, countFuelingShips.value.toString());
    });

    const playerId = ref(new URLSearchParams(window.location.search).get('playerId') || getSavedPlayerID() || '');
    const backup = ref<ei.IBackup | null>(null);
    const loading = ref(false);
    const loadError = ref<string | null>(null);

    async function loadBackup(eid: string) {
      loading.value = true;
      loadError.value = null;
      try {
        const data = await requestFirstContact(eid);
        if (!data.backup || !data.backup.game) {
          throw new UserBackupEmptyError(eid);
        }
        backup.value = data.backup;
        savePlayerID(eid);
      } catch (err) {
        backup.value = null;
        loadError.value = err instanceof Error ? err.message : String(err);
      } finally {
        loading.value = false;
      }
    }

    function submitPlayerId(eid: string) {
      if (!PlayerIdSchema.safeParse(eid).success) {
        return;
      }
      playerId.value = eid;
      void loadBackup(eid);
    }

    // The ship currently being fueled, from the virtue side when virtue farming.
    const fuelingMissions = computed(() => {
      const artifactsDb = backup.value?.artifactsDb;
      if (!artifactsDb) {
        return [];
      }
      const info = useVirtueFuels.value ? artifactsDb.virtueAfxDb?.fuelingMission : artifactsDb.fuelingMission;
      return info && info.ship != null && info.durationType != null ? [new Mission(info)] : [];
    });

    // Fuel already loaded into the ship(s) currently being fueled, grouped by mission type index.
    const fuelingByMission = computed(() => {
      const entries: Array<Array<Map<ei.Egg, number>>> = missions.map(() => []);
      for (const mission of fuelingMissions.value) {
        const index = missions.findIndex(
          t => t.shipType === mission.shipType && t.durationType === mission.durationType
        );
        if (index < 0) {
          continue;
        }
        const loaded = new Map<ei.Egg, number>();
        for (const fuel of mission.fuels) {
          loaded.set(fuel.egg, (loaded.get(fuel.egg) ?? 0) + fuel.amount);
        }
        entries[index].push(loaded);
      }
      return entries;
    });

    function fuelingEntriesFor(missionIndex: number) {
      return countFuelingShips.value ? fuelingByMission.value[missionIndex] : [];
    }

    function fuelingCountFor(missionIndex: number) {
      return fuelingEntriesFor(missionIndex).length;
    }

    function fuelingTitle(missionIndex: number) {
      const count = fuelingCountFor(missionIndex);
      return count > 0
        ? `${count} fueling ship${count === 1 ? '' : 's'} counted, including the fuel needed to finish fueling`
        : undefined;
    }

    function missionFuelsFor(mission: (typeof missions)[number]) {
      return useVirtueFuels.value ? mission.virtueFuels : mission.defaultFuels;
    }

    // The planned count always includes any ship that is already fueling.
    function effectiveCountFor(missionIndex: number) {
      return Math.max(Math.floor(counts.value[missionIndex] || 0), fuelingCountFor(missionIndex));
    }

    // Fuel per egg: whole missions plus whatever is still needed to finish fueling.
    function fuelNeededFor(missionIndex: number) {
      const mission = missions[missionIndex];
      const fuel = new Map<ei.Egg, number>();
      const add = (egg: ei.Egg, amount: number) => fuel.set(egg, (fuel.get(egg) ?? 0) + amount);

      const wholeMissions = effectiveCountFor(missionIndex) - fuelingCountFor(missionIndex);
      for (const { egg, amount } of missionFuelsFor(mission)) {
        add(egg, amount * wholeMissions);
      }
      for (const loaded of fuelingEntriesFor(missionIndex)) {
        for (const { egg, amount } of missionFuelsFor(mission)) {
          add(egg, Math.max(0, amount - (loaded.get(egg) ?? 0)));
        }
      }
      return fuel;
    }

    if (playerId.value) {
      void loadBackup(playerId.value);
    }

    const counts = ref<(number | null)[]>(loadCounts());
    const clear = () => {
      counts.value = missions.map(() => null);
    };
    const setMaxCount = (missionIndex: number) => {
      const mission = missions[missionIndex];
      const missionFuels = missionFuelsFor(mission);

      // If ignoreHumility is on and this mission only uses humility fuel, do nothing
      if (ignoreHumility.value) {
        const nonHumilityFuels = missionFuels.filter(f => f.egg !== ei.Egg.HUMILITY);
        if (nonHumilityFuels.length === 0) {
          return;
        }
      }

      // Calculate currently used fuel (excluding the mission we're setting max for)
      let currentlyUsedFuel = 0;
      missions.forEach((_, i) => {
        if (i === missionIndex) return; // Skip the current mission
        fuelNeededFor(i).forEach((amount, egg) => {
          if (ignoreHumility.value && egg === ei.Egg.HUMILITY) {
            return;
          }
          currentlyUsedFuel += amount;
        });
      });

      // Fuel still needed to finish fueling this mission's own ship(s)
      let fuelingFuel = 0;
      for (const loaded of fuelingEntriesFor(missionIndex)) {
        for (const { egg, amount } of missionFuels) {
          if (ignoreHumility.value && egg === ei.Egg.HUMILITY) {
            continue;
          }
          fuelingFuel += Math.max(0, amount - (loaded.get(egg) ?? 0));
        }
      }

      // Calculate total fuel per mission (excluding humility if ignored)
      let totalFuelPerMission = 0;
      for (const { egg, amount } of missionFuels) {
        if (ignoreHumility.value && egg === ei.Egg.HUMILITY) {
          continue;
        }
        totalFuelPerMission += amount;
      }

      // Calculate max number of whole missions based on remaining capacity, then
      // add back the ship(s) that are already fueling and count toward this number.
      const remainingCapacity = fuelTankCapacity.value - currentlyUsedFuel - fuelingFuel;
      const maxCount = totalFuelPerMission > 0 ? Math.floor((remainingCapacity - 1) / totalFuelPerMission) : 0;

      counts.value[missionIndex] = Math.max(0, maxCount) + fuelingCountFor(missionIndex);
    };

    const isMissionInfinite = (mission: (typeof missions)[number]) => {
      if (!ignoreHumility.value || !useVirtueFuels.value) {
        return false;
      }
      // Check if this is a chicken one, nine, or heavy mission
      const isChickenMission =
        mission.shipType === ei.MissionInfo.Spaceship.CHICKEN_ONE ||
        mission.shipType === ei.MissionInfo.Spaceship.CHICKEN_NINE ||
        mission.shipType === ei.MissionInfo.Spaceship.CHICKEN_HEAVY;
      return isChickenMission;
    };

    watch(
      counts,
      () => {
        setLocalStorage(COUNTS_LOCALSTORAGE_KEY, JSON.stringify(counts.value));
      },
      { deep: true }
    );

    const fuels = computed(() => {
      const fuelAmount: Map<ei.Egg, number> = new Map(eggList.map(egg => [egg, 0]));
      missions.forEach((_, i) => {
        fuelNeededFor(i).forEach((amount, egg) => {
          fuelAmount.set(egg, (fuelAmount.get(egg) ?? 0) + amount);
        });
      });
      return fuelAmount;
    });
    const totalFuel = computed(() => {
      // Object.values(fuels.value).reduce((sum, { amount }) => sum + amount, 0)
      let total = 0;
      fuels.value.forEach((fuelUsed, egg) => {
        // Skip humility fuel if ignoreHumility is checked
        if (ignoreHumility.value && egg === ei.Egg.HUMILITY) {
          return;
        }
        total += fuelUsed;
      });
      return total;
    });
    const fuelTankPercentage = computed(() => (totalFuel.value / fuelTankCapacity.value) * 100);
    const fuelTankOverCapacity = computed(() => totalFuel.value >= fuelTankCapacity.value);

    const missionBreakdown = computed(() => {
      const breakdown: Array<{
        missionIndex: number;
        missionName: string;
        count: number;
        fuelingCount: number;
        fuelPerMission: Map<ei.Egg, number>;
        totalFuel: Map<ei.Egg, number>;
      }> = [];

      missions.forEach((mission, i) => {
        const requestedCount = Math.floor(counts.value[i] || 0);
        const fuelingCount = fuelingCountFor(i);
        if (requestedCount <= 0 && fuelingCount <= 0) return;

        const count = effectiveCountFor(i);
        const fuelPerMission = new Map<ei.Egg, number>();

        for (const { egg, amount } of missionFuelsFor(mission)) {
          fuelPerMission.set(egg, amount);
        }

        breakdown.push({
          missionIndex: i,
          missionName: mission.name,
          count,
          fuelingCount,
          fuelPerMission,
          totalFuel: fuelNeededFor(i),
        });
      });

      return breakdown;
    });

    const launchPoints = computed(() => {
      const lps = ships.map(() => 0);
      missions.forEach((mission, i) => {
        const count = effectiveCountFor(i);
        lps[mission.shipType] += durationTypeLaunchPoints(mission.durationType) * count;
      });
      return lps;
    });

    return {
      ships,
      spaceshipName,
      eggName,
      eggIconPath,
      missions,
      fuelTankSizes,
      fuelTankLevel,
      fuelTankCapacity,
      useVirtueFuels,
      ignoreHumility,
      countFuelingShips,
      counts,
      clear,
      setMaxCount,
      isMissionInfinite,
      fuels,
      totalFuel,
      fuelTankPercentage,
      fuelTankOverCapacity,
      missionBreakdown,
      launchPoints,
      durationTypeFgClass,
      formatEIValue,
      iconURL,
      playerId,
      loading,
      loadError,
      submitPlayerId,
      fuelingCountFor,
      fuelingTitle,
    };
  },
});

function loadFuelTankLevel() {
  const maxLevel = fuelTankSizes.length - 1;
  const s = getLocalStorage(FUEL_TANK_LEVEL_LOCALSTORAGE_KEY);
  if (s === undefined) {
    return maxLevel;
  }
  let parsed;
  try {
    parsed = parseInt(s);
  } catch (err) {
    console.warn(`${FUEL_TANK_LEVEL_LOCALSTORAGE_KEY}: ${s}: ${err}`);
    return maxLevel;
  }
  if (typeof parsed !== 'number' || !(parsed >= 0 && parsed <= maxLevel)) {
    console.warn(`${FUEL_TANK_LEVEL_LOCALSTORAGE_KEY}: ${s}: invalid level`);
    return maxLevel;
  }
  return parsed;
}

function loadCounts(): (number | null)[] {
  const defaultCounts = missions.map(() => null);
  const s = getLocalStorage(COUNTS_LOCALSTORAGE_KEY);
  if (s === undefined) {
    return defaultCounts;
  }
  let parsed;
  try {
    parsed = JSON.parse(s);
  } catch (err) {
    console.warn(`${COUNTS_LOCALSTORAGE_KEY}: ${s}: ${err}`);
    return defaultCounts;
  }
  if (!Array.isArray(parsed)) {
    console.warn(`${COUNTS_LOCALSTORAGE_KEY}: ${s}: not an array`);
    return defaultCounts;
  }
  if (parsed.length !== missions.length) {
    console.warn(`${COUNTS_LOCALSTORAGE_KEY}: ${s}: unexpected length`);
    return defaultCounts;
  }
  for (const el of parsed) {
    if (el !== null && (typeof el !== 'number' || !Number.isFinite(el) || el < 0)) {
      console.warn(`${COUNTS_LOCALSTORAGE_KEY}: ${s}: element not number or null`);
      return defaultCounts;
    }
  }
  return parsed;
}

function durationTypeLaunchPoints(durationType: ei.MissionInfo.DurationType) {
  switch (durationType) {
    case 0:
      return 1.0;
    case 1:
      return 1.4;
    case 2:
      return 1.8;
    default:
      return 0;
  }
}

function durationTypeFgClass(durationType: ei.MissionInfo.DurationType) {
  switch (durationType) {
    case 0:
      return 'text-blue-500';
    case 1:
      return 'text-purple-500';
    case 2:
      return 'text-yellow-500';
    default:
      return '';
  }
}
</script>
