<!-- eslint-disable vue/first-attribute-linebreak -->
<template>
  <div class="my-4 bg-white dark:bg-gray-800 shadow overflow-hidden ultrawide:rounded-lg">
    <div class="px-4 py-4 sm:px-6" :class="completionStatusBgColorClass(leagueStatus.completionStatus)">
      <div class="relative -ml-4 -mt-2 sm:flex items-start justify-between">
        <div class="flex-grow ml-4 mt-2">
          <h2 class="text-lg leading-6 font-medium text-gray-900 dark:text-gray-100">
            <base-icon
              v-tippy="{ content: eggTooltip(egg, contract.customEggId) }"
              :icon-rel-path="eggIconPath(egg, contract.customEggId)"
              :size="64"
              class="inline-block align-middle relative -top-px -left-1 h-6 w-6"
            />
            <base-click-to-copy :text="status.contractId" class="text-gray-900 dark:text-gray-100 mr-0.5">
              {{ contract.name }}
              <template #tooltip> Copy contract ID &lsquo;{{ status.contractId }}&rsquo; to clipboard </template>
            </base-click-to-copy>
            <template v-if="grade">
              <contract-grade-label :grade="grade" class="inline-block relative h-8 mr-1" />
            </template>
            <template v-else-if="league !== null">
              <contract-league-label :league="league" class="relative -top-px mr-1" />
            </template>
            <span
              v-if="contract.maxCoopSize && !leagueStatus.hasEnded"
              class="px-2.5 py-0.5 rounded-full text-xs font-medium text-white whitespace-nowrap relative -top-px"
              :class="openings > 0 ? 'bg-green-600' : 'bg-gray-400 dark:bg-gray-500'"
            >
              <template v-if="openings > 0">{{ openings }} open</template>
              <template v-else>Full</template>
            </span>
          </h2>
          <div class="flex items-center">
            <span class="flex items-center justify-center relative h-6 w-6 -left-1">
              <svg viewBox="0 0 640 512" class="h-3.5 text-gray-400 dark:text-gray-300">
                <path
                  fill="currentColor"
                  d="M96 224c35.3 0 64-28.7 64-64s-28.7-64-64-64-64 28.7-64 64 28.7 64 64 64zm448 0c35.3 0 64-28.7 64-64s-28.7-64-64-64-64 28.7-64 64 28.7 64 64 64zm32 32h-64c-17.6 0-33.5 7.1-45.1 18.6 40.3 22.1 68.9 62 75.1 109.4h66c17.7 0 32-14.3 32-32v-32c0-35.3-28.7-64-64-64zm-256 0c61.9 0 112-50.1 112-112S381.9 32 320 32 208 82.1 208 144s50.1 112 112 112zm76.8 32h-8.3c-20.8 10-43.9 16-68.5 16s-47.6-6-68.5-16h-8.3C179.6 288 128 339.6 128 403.2V432c0 26.5 21.5 48 48 48h288c26.5 0 48-21.5 48-48v-28.8c0-63.6-51.6-115.2-115.2-115.2zm-223.7-13.4C161.5 263.1 145.6 256 128 256H64c-35.3 0-64 28.7-64 64v32c0 17.7 14.3 32 32 32h65.9c6.3-47.4 34.9-87.3 75.2-109.4z"
                />
              </svg>
            </span>
            <base-click-to-copy
              :text="status.coopCode"
              class="pl-px text-sm text-gray-700 dark:text-gray-300 truncate"
              :style="{ maxWidth: 'min(20rem, 50vw)' }"
            />
            <template v-if="contract.minutesPerToken">
              <base-icon icon-rel-path="egginc/b_icon_token.png" :size="64" class="block h-5 w-5 ml-1.5" />
              <span class="pl-px text-sm text-gray-700 dark:text-gray-300 truncate">
                {{ contract.minutesPerToken }}m
              </span>
            </template>
            <!-- public/private -->
            <svg
              v-tippy="{ content: status.isPublic ? 'Public coop' : 'Private coop' }"
              class="h-4 w-4 text-gray-400 dark:text-gray-300 ml-1.5"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <template v-if="status.isPublic">
                <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
                <path
                  fill-rule="evenodd"
                  d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z"
                  clip-rule="evenodd"
                />
              </template>
              <template v-else>
                <path
                  fill-rule="evenodd"
                  d="M3.707 2.293a1 1 0 00-1.414 1.414l14 14a1 1 0 001.414-1.414l-1.473-1.473A10.014 10.014 0 0019.542 10C18.268 5.943 14.478 3 10 3a9.958 9.958 0 00-4.512 1.074l-1.78-1.781zm4.261 4.26l1.514 1.515a2.003 2.003 0 012.45 2.45l1.514 1.514a4 4 0 00-5.478-5.478z"
                  clip-rule="evenodd"
                />
                <path
                  d="M12.454 16.697L9.75 13.992a4 4 0 01-3.742-3.741L2.335 6.578A9.98 9.98 0 00.458 10c1.274 4.057 5.065 7 9.542 7 .847 0 1.669-.105 2.454-.303z"
                />
              </template>
            </svg>
            <!-- share button -->
            <coop-card-share-sheet
              class="ml-1.5"
              :contract-id="status.contractId"
              :coop-code="status.coopCode"
              :end-time="leagueStatus.expectedFinalCompletionDateOfflineAdjusted.unix()"
            />
          </div>
        </div>

        <contract-status-label :status="leagueStatus.completionStatus" />

        <div class="absolute right-0 bottom-0 sm:bottom-1">
          <auto-refreshed-relative-time :reference-time="status.refreshTime">
            <template #default="{ relativeTime, referenceTimeFormatted, triggerRefresh }">
              <span class="flex items-center space-x-0.5" :style="{ maxWidth: '50vw' }">
                <span
                  v-tippy="{
                    content: `Last refreshed ${referenceTimeFormatted}`,
                  }"
                  class="text-xs text-gray-500 dark:text-gray-400 cursor-help truncate"
                >
                  Refreshed {{ relativeTime }}
                </span>
                <svg
                  v-tippy="{ content: 'Refresh' }"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  class="h-3.5 w-3.5 text-gray-500 dark:text-gray-400 focus:outline-none cursor-pointer select-none"
                  @click="triggerRefresh"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
              </span>
            </template>
          </auto-refreshed-relative-time>
        </div>
      </div>
    </div>

    <div class="border-t border-gray-200 dark:border-gray-700 px-4 py-4 sm:px-6 space-y-4">
      <dl class="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <div v-if="!contract.gradeSpecs" class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Created by</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            <template v-if="status.creator">
              <template v-if="devmode">
                <base-click-to-copy :text="status.creator.id" class="block text-gray-900 dark:text-gray-100 truncate">
                  {{ status.creator.name }}
                  <template #tooltip>Click to copy ID: {{ status.creator.id }}</template>
                </base-click-to-copy>
              </template>
              <template v-else>
                {{ status.creator.name }}
              </template>
            </template>
            <template v-else-if="status.creatorName">
              <template v-if="devmode">
                <base-click-to-copy :text="status.creatorId" class="block text-gray-900 dark:text-gray-100 truncate">
                  {{ status.creatorName }}
                  <template #tooltip>Click to copy ID: {{ status.creatorId }}</template>
                </base-click-to-copy>
              </template>
              <template v-else>
                {{ status.creatorName }}
              </template>
            </template>
            <template v-else>
              <span
                v-tippy="{
                  content: status.cannotDetermineCreator
                    ? 'Due to changes to the Egg, Inc. API, it is no longer possible to determine the creator.'
                    : 'The creator has left.',
                }"
                class="cursor-help"
                >&ndash;</span
              >
            </template>
          </dd>
        </div>
        <div v-else class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Modifiers</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            {{ modifiers.join(', ') }}
          </dd>
        </div>
        <div class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Players</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            {{ status.contributors.length }} / {{ contract.maxCoopSize }}
          </dd>
        </div>
        <div class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Eggs shipped</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            <span class="text-green-500">{{ formatEIValue(status.eggsLaid) }}</span> /
            {{ formatEIValue(leagueStatus.finalTarget, { trim: true }) }}
          </dd>
        </div>
        <div class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Hourly production rate</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)">{{
              formatEIValue(status.eggsPerHour)
            }}</span>
            <template v-if="leagueStatus.requiredEggsPerHour !== null">
              current / {{ formatEIValue(leagueStatus.requiredEggsPerHour) }} required
            </template>
          </dd>
        </div>
        <div class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Time to complete, offline adjusted</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            <tippy class="text-gray-900 dark:text-gray-100">
              <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)">{{
                formatDuration(leagueStatus.expectedTimeToCompleteOfflineAdjusted)
              }}</span>
              expected
              <template v-if="leagueStatus.expectedTimeToCompleteOfflineAdjusted > 0" #content>
                <p>
                  Expected to complete at
                  <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)">
                    {{ leagueStatus.expectedFinalCompletionDateOfflineAdjusted.format('YYYY-MM-DD HH:mm') }} </span
                  >.
                </p>
                <template v-if="grade">
                  <p>
                    Predicted total time taken for contract completion, offline adjusted:
                    <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)">
                      {{ formatDuration(offlineDuration) }}
                    </span>
                  </p>
                </template>
                <br />
                <p>Assumes that all players will check-in right before completion.</p>
              </template>
            </tippy>
            /
            <tippy class="text-gray-900 dark:text-gray-100">
              {{ formatDuration(max(status.secondsRemaining, 0)) }} remaining
              <template #content>
                {{ status.secondsRemaining > 0 ? 'Expires' : 'Expired' }} at
                {{ status.expirationTime.format('YYYY-MM-DD HH:mm') }}
              </template>
            </tippy>
          </dd>
        </div>
        <div class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 flex flex-row dark:text-gray-400">
            <template
              v-if="leagueStatus.hasEnded && expectedTimeToCompleteRecentOfflineAdjusted <= 0 && completionTime > 0"
            >
              Total time taken for contract completion
            </template>
            <template v-else>
              Time to complete,
              <span class="relative inline-block mx-0.5 cursor-pointer">
                <span class="underline decoration-dotted font-medium"> recent ({{ recentWindowLabel }}) </span>
                <select
                  v-model="recentWindowSeconds"
                  class="absolute inset-0 opacity-0 cursor-pointer w-full"
                  @change="onRecentWindowChange"
                >
                  <option v-for="opt in recentWindowOptions" :key="opt.seconds" :value="opt.seconds">
                    {{ opt.label }}
                  </option>
                </select>
              </span>
              checkins only
              <base-warning
                v-if="anyPlayerPrivate && expectedTimeToCompleteRecentOfflineAdjusted > 0"
                v-tippy="'This is a conservative estimate due to some players having private farms'"
                class="mx-0.5 translate-y-0.5"
              />
            </template>
          </dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            <tippy class="text-gray-900 dark:text-gray-100">
              <span
                v-if="leagueStatus.hasEnded && expectedTimeToCompleteRecentOfflineAdjusted <= 0 && completionTime > 0"
                :class="completionStatusFgColorClass(leagueStatus.completionStatus)"
              >
                {{ formatDuration(completionTime) }}
              </span>
              <template v-else>
                <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)"
                  >{{ formatDuration(expectedTimeToCompleteRecentOfflineAdjusted) }}
                </span>
                expected
              </template>
              <template v-if="expectedTimeToCompleteRecentOfflineAdjusted > 0" #content>
                <p>
                  The expected completion time taking into account offline eggs from members who checked in within the
                  last {{ recentWindowLabel }} is
                  <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)">
                    {{ expectedFinalCompletionDateRecentOfflineAdjusted.format('YYYY-MM-DD HH:mm') }} </span
                  >.
                </p>
                <template v-if="grade">
                  <p>
                    Predicted total time taken for contract completion, recent checkins:
                    <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)">
                      {{ formatDuration(recentDuration) }}
                    </span>
                  </p>
                </template>
                <br />
                <p>
                  {{ recentContributors.length }} / {{ status.contributors.length }} players checked in within the last
                  {{ recentWindowLabel }}, contributing
                  <span :class="completionStatusFgColorClass(leagueStatus.completionStatus)">
                    {{ formatEIValue(recentEggsPerHour) }}/hr</span
                  >
                  ({{ ((recentEggsPerHour / status.eggsPerHour) * 100).toFixed(0) }}% of total rate).
                </p>
              </template>
              <template v-else-if="!leagueStatus.hasEnded && expectedTimeToCompleteRecentOfflineAdjusted <= 0" #content>
                <p>The coop should complete after enough members check-in.</p>
              </template>
            </tippy>
          </dd>
        </div>
        <div v-if="scoreForecast" class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Estimated contract score</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            <tippy class="text-gray-900 dark:text-gray-100">
              <span v-if="scoreForecast.min.score === scoreForecast.max.score">
                {{ formatWithThousandSeparators(scoreForecast.min.score) }}
              </span>
              <span v-else>
                {{ formatWithThousandSeparators(scoreForecast.min.score) }}&ndash;{{
                  formatWithThousandSeparators(scoreForecast.max.score)
                }}
              </span>
              <template #content>
                <p v-if="isCompleted">
                  Estimated contract score for this completed contract<template v-if="completionTime > 0">
                    ({{ formatDuration(completionTime) }} completion time)</template
                  >.
                </p>
                <p v-else>
                  Estimated contract score if the coop completes at
                  <span class="text-blue-300">{{
                    expectedFinalCompletionDateRecentOfflineAdjusted.format('YYYY-MM-DD HH:mm')
                  }}</span>
                  ({{ formatDuration(expectedTimeToCompleteRecentOfflineAdjusted) }}), based on recent
                  {{ recentWindowLabel }} check-ins.
                </p>
                <p v-if="scoreForecast.min.score !== scoreForecast.max.score" class="mt-2">
                  {{ dashboardScoreRangeBasis }}
                </p>
                <template v-if="scoreDisplay">
                  <p class="mt-2">
                    <span class="inline-block w-32 text-right">Contr. Ratio:</span>
                    <span class="text-blue-300">{{ scoreDisplay.ratio }}</span>
                  </p>
                  <p>
                    <span class="inline-block w-32 text-right">Pred. Buff:</span>
                    <span class="text-blue-300">{{ scoreDisplay.buff }}</span>
                  </p>
                  <p>
                    <span class="inline-block w-32 text-right">Pred. Teamwork:</span>
                    <span class="text-blue-300">{{ scoreDisplay.teamwork }}</span>
                  </p>
                  <p v-if="scoreDisplay.tokenCredit">
                    <span class="inline-block w-32 text-right">Token credit:</span>
                    <span class="text-blue-300">{{ scoreDisplay.tokenCredit }}</span>
                  </p>
                  <p>
                    <span class="inline-block w-32 text-right">Pred. CS:</span>
                    <span class="text-blue-300 font-semibold">{{ scoreDisplay.score }}</span>
                  </p>
                </template>
                <br />
                <p v-if="isCompleted">Artifact credit is weighted by your buff history through completion.</p>
                <p v-else>
                  Assumes you keep producing at your current rate until completion. Artifact credit is weighted by your
                  buff history through now, then by the equipment scenarios for the rest of the contract.
                </p>
              </template>
            </tippy>
          </dd>
        </div>
        <div class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Total earnings boost</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            {{ (status.totalEarningsBoost * 100).toFixed(0) }}%
          </dd>
        </div>
        <div class="sm:col-span-1">
          <dt class="text-sm font-medium text-gray-500 dark:text-gray-400">Total egg laying rate boost</dt>
          <dd class="mt-1 text-sm text-gray-900 dark:text-gray-100">
            {{ (status.totalEggLayingRateBoost * 100).toFixed(0) }}%
          </dd>
        </div>
      </dl>

      <contract-progress-bar
        :eggs-laid="status.eggsLaid"
        :eggs-laid-offline-adjusted="status.eggsLaidOfflineAdjusted"
        :projected-eggs-laid="status.projectedEggsLaid"
        :league-status="leagueStatus"
      />
    </div>

    <div class="flex flex-col">
      <div class="-my-2 overflow-x-auto sm:-mx-6 lg:-mx-8">
        <div class="py-2 align-middle inline-block min-w-full sm:px-6 lg:px-8">
          <div class="shadow overflow-hidden border-b border-gray-200 dark:border-gray-700">
            <coop-card-contribution-table
              :egg="egg"
              :coop-status="status"
              :target="leagueStatus.finalTarget"
              :custom-egg-id="contract.customEggId"
              :score-forecasts="contributorScoreForecasts"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, inject, PropType, ref, toRefs } from 'vue';
import { Tippy } from 'vue-tippy';

import {
  ContractCompletionStatus,
  ContractScoreRange,
  Contributor,
  CoopStatus,
  dashboardScoreRangeBasis,
  eggIconPath,
  forecastContractScore,
  formatEIValue,
  formatDuration,
  getModifiers,
  inventoryScenarioRates,
  artifactBonusesFromInventoryDb,
} from '@/lib';
import { ei, getLocalStorageNoPrefix, Inventory, setLocalStorageNoPrefix } from 'lib';
import { completionStatusFgColorClass, completionStatusBgColorClass } from '@/styles';
import { devmodeKey } from '@/symbols';
import { eggTooltip, formatWithThousandSeparators } from '@/utils';
import BaseIcon from 'ui/components/BaseIcon.vue';
import BaseWarning from 'ui/components/BaseWarning.vue';
import ContractLeagueLabel from '@/components/ContractLeagueLabel.vue';
import ContractGradeLabel from '@/components/ContractGradeLabel.vue';
import ContractStatusLabel from '@/components/ContractStatusLabel.vue';
import CoopCardShareSheet from '@/components/CoopCardShareSheet.vue';
import ContractProgressBar from '@/components/ContractProgressBar.vue';
import CoopCardContributionTable from '@/components/CoopCardContributionTable.vue';
import BaseClickToCopy from '@/components/BaseClickToCopy.vue';
import AutoRefreshedRelativeTime from '@/components/AutoRefreshedRelativeTime.vue';
import dayjs from 'dayjs';

const RECENT_WINDOW_KEY = 'recentCheckinWindow';

const RECENT_WINDOW_OPTIONS = [
  { label: '15m', seconds: 15 * 60 },
  { label: '30m', seconds: 30 * 60 },
  { label: '1h', seconds: 3600 },
  { label: '2h', seconds: 2 * 3600 },
  { label: '4h', seconds: 4 * 3600 },
  { label: '8h', seconds: 8 * 3600 },
  { label: '12h', seconds: 12 * 3600 },
  { label: '1d', seconds: 86400 },
];

const DEFAULT_SECONDS = 86400;

function findClosestOption(seconds: number) {
  return (
    RECENT_WINDOW_OPTIONS.find(o => o.seconds === seconds) ??
    RECENT_WINDOW_OPTIONS.reduce((best, o) =>
      Math.abs(o.seconds - seconds) < Math.abs(best.seconds - seconds) ? o : best
    )
  );
}

const storedStr = getLocalStorageNoPrefix(RECENT_WINDOW_KEY);
const storedSeconds = storedStr ? parseInt(storedStr) || DEFAULT_SECONDS : DEFAULT_SECONDS;
const recentWindowSeconds = ref(findClosestOption(storedSeconds).seconds);

export default defineComponent({
  components: {
    BaseIcon,
    BaseWarning,
    ContractLeagueLabel,
    ContractGradeLabel,
    ContractStatusLabel,
    CoopCardShareSheet,
    ContractProgressBar,
    CoopCardContributionTable,
    BaseClickToCopy,
    AutoRefreshedRelativeTime,
    Tippy,
  },
  props: {
    status: {
      type: Object as PropType<CoopStatus>,
      required: true,
    },
    userId: {
      type: String as PropType<string | undefined>,
      default: undefined,
    },
    userName: {
      type: String as PropType<string | undefined>,
      default: undefined,
    },
    coopUserId: {
      type: String as PropType<string | undefined>,
      default: undefined,
    },
    artifactsDb: {
      type: Object as PropType<ei.IArtifactsDB | null>,
      default: null,
    },
    artifactSlots: {
      type: Number,
      default: 4,
    },
  },
  setup(props) {
    const devmode = inject(devmodeKey);
    const { status, userId, userName, coopUserId, artifactsDb, artifactSlots } = toRefs(props);

    const grades = computed(() => ['GRADE_C', 'GRADE_B', 'GRADE_A', 'GRADE_AA', 'GRADE_AAA'] as const);
    const contract = computed(() => status.value.contract!);
    const egg = computed(() => contract.value.egg!);
    const league = computed(() => status.value.league);
    const grade = computed(() => status.value.grade || 5);
    const gradeSpec = computed(() => contract.value.gradeSpecs?.[grade.value - 1]);
    const leagueStatus = computed(() => status.value.leagueStatus!);
    const anyPlayerPrivate = computed(() => status.value.contributors.find(c => !c.farmShared) != null);
    const openings = computed(() => Math.max((contract.value.maxCoopSize || 0) - status.value.contributors.length, 0));
    const startDate = computed(
      () => Date.now() / 1000 + status.value.secondsRemaining - (gradeSpec.value?.lengthSeconds || 0)
    );
    const onlineDuration = computed(() => leagueStatus.value.expectedFinalCompletionDate.unix() - startDate.value);
    const offlineDuration = computed(
      () => leagueStatus.value.expectedFinalCompletionDateOfflineAdjusted.unix() - startDate.value
    );
    const modifiers = computed(() => (gradeSpec.value ? getModifiers(gradeSpec.value) : ['']));
    const contractlength = computed(
      () => contract.value.gradeSpecs?.[grade.value - 1].lengthSeconds ?? contract.value.lengthSeconds ?? 0
    );
    const completionTime = computed(() => {
      if (status.value.secondsSinceAllGoalsAchieved && contract.value.startTime) {
        return contractlength.value - status.value.secondsRemaining - status.value.secondsSinceAllGoalsAchieved;
      }
      return 0;
    });
    const isCompleted = computed(() => leagueStatus.value.completionStatus === ContractCompletionStatus.HasCompleted);

    function applyRecentWindow() {
      setLocalStorageNoPrefix(RECENT_WINDOW_KEY, String(recentWindowSeconds.value));
    }

    function onRecentWindowChange() {
      applyRecentWindow();
    }

    const recentWindowLabel = computed(
      () =>
        RECENT_WINDOW_OPTIONS.find(o => o.seconds === recentWindowSeconds.value)?.label ??
        `${recentWindowSeconds.value / 60}m`
    );

    const eggsLaidRecentOfflineAdjusted = computed(() => {
      const window = recentWindowSeconds.value;
      let eggs = status.value.eggsLaid;
      for (const c of status.value.contributors) {
        if (c.offlineSeconds <= window) {
          eggs += c.offlineEggs;
        }
      }
      return leagueStatus.value ? Math.min(eggs, leagueStatus.value.finalTarget) : eggs;
    });

    const recentContributors = computed(() =>
      status.value.contributors.filter(c => c.offlineSeconds <= recentWindowSeconds.value)
    );

    const recentEggsPerHour = computed(() => recentContributors.value.reduce((sum, c) => sum + c.eggsPerHour, 0));

    const expectedTimeToCompleteRecentOfflineAdjusted = computed(() => {
      if (!leagueStatus.value) return 0;
      const eggs = eggsLaidRecentOfflineAdjusted.value;
      const target = leagueStatus.value.finalTarget;
      if (eggs >= target) return 0;
      if (recentEggsPerHour.value <= 0) return Infinity;
      return ((target - eggs) / recentEggsPerHour.value) * 3600;
    });

    const expectedFinalCompletionDateRecentOfflineAdjusted = computed(() =>
      dayjs().add(expectedTimeToCompleteRecentOfflineAdjusted.value, 's')
    );

    const recentDuration = computed(
      () => expectedFinalCompletionDateRecentOfflineAdjusted.value.unix() - startDate.value
    );

    const myContributor = computed(() => {
      if (coopUserId.value) {
        const byUuid = status.value.contributors.find(c => c.uuid === coopUserId.value);
        if (byUuid) return byUuid;
      }
      if (userId.value) {
        const byId = status.value.contributors.find(c => c.id === userId.value);
        if (byId) return byId;
      }
      if (userName.value) {
        const byName = status.value.contributors.filter(c => c.name === userName.value);
        if (byName.length === 1) return byName[0];
      }
      return null;
    });

    const scoreWindow = computed(() => {
      const spec = gradeSpec.value;
      const statusLeague = leagueStatus.value;
      if (!spec?.lengthSeconds || !statusLeague) return null;
      const lengthSeconds = spec.lengthSeconds;
      const elapsedSeconds = lengthSeconds - status.value.secondsRemaining;
      if (!(elapsedSeconds >= 0)) return null;

      if (isCompleted.value) {
        return {
          lengthSeconds,
          elapsedSeconds,
          durationSeconds: completionTime.value > 0 ? completionTime.value : elapsedSeconds,
        };
      }
      if (statusLeague.hasEnded) return null;
      const readySeconds = expectedTimeToCompleteRecentOfflineAdjusted.value;
      if (!Number.isFinite(readySeconds) || readySeconds < 0) return null;
      return { lengthSeconds, elapsedSeconds, durationSeconds: elapsedSeconds + readySeconds };
    });

    const inventory = computed(() => (artifactsDb.value ? new Inventory(artifactsDb.value) : null));
    const bestArtifacts = computed(() => artifactBonusesFromInventoryDb(artifactsDb.value));
    const myScenarioRates = computed(() => {
      const me = myContributor.value;
      const inv = inventory.value;
      if (!me || !inv || !me.farmShared) return null;
      const { hourlyLayingRateUncapped, hourlyShippingCapacity } = me;
      if (hourlyLayingRateUncapped == null || hourlyShippingCapacity == null) return null;
      const currentLayMultiplier = me.artifacts.eggLayingRateMultiplier;
      const currentShippingMultiplier = me.artifacts.shippingCapacityMultiplier;
      if (!(currentLayMultiplier > 0) || !(currentShippingMultiplier > 0)) return null;
      return inventoryScenarioRates(
        me.artifacts,
        inv,
        artifactSlots.value,
        hourlyLayingRateUncapped / currentLayMultiplier,
        hourlyShippingCapacity / currentShippingMultiplier
      );
    });

    const contributorScoreForecasts = computed(() => {
      const window = scoreWindow.value;
      const statusLeague = leagueStatus.value;
      if (!window || !statusLeague) return null;
      const coopCapacity = contract.value.maxCoopSize ?? status.value.contributors.length;
      const members = status.value.contributors.length;
      const observedAt = status.value.refreshTime.unix();
      const forecasts = new Map<Contributor, ContractScoreRange | null>();
      for (const contributor of status.value.contributors) {
        const isSelf = contributor === myContributor.value;
        forecasts.set(
          contributor,
          forecastContractScore({
            grade: grade.value,
            lengthSeconds: window.lengthSeconds,
            elapsedSeconds: window.elapsedSeconds,
            durationSeconds: window.durationSeconds,
            coopCapacity,
            members,
            finalTarget: statusLeague.finalTarget,
            eggsLaid: contributor.eggsLaid,
            offlineEggs: contributor.offlineEggs,
            eggsPerHour: contributor.eggsPerHour,
            hourlyLayingRateUncapped: contributor.hourlyLayingRateUncapped,
            hourlyShippingCapacity: contributor.hourlyShippingCapacity,
            buffHistory: contributor.buffHistory,
            equippedArtifacts: contributor.farmShared ? contributor.artifacts : null,
            bestArtifacts: isSelf ? bestArtifacts.value : null,
            scenarioRates: isSelf ? myScenarioRates.value : null,
            completed: isCompleted.value,
            observedAt,
          })
        );
      }
      return forecasts;
    });

    const scoreForecast = computed(() => {
      const me = myContributor.value;
      return me ? (contributorScoreForecasts.value?.get(me) ?? null) : null;
    });

    const scoreDisplay = computed(() => {
      const forecast = scoreForecast.value;
      if (!forecast) return null;
      const { min, max } = forecast;
      const range = (lo: number, hi: number, format: (value: number) => string): string => {
        const a = Math.min(lo, hi);
        const b = Math.max(lo, hi);
        return a === b ? format(a) : `${format(a)}–${format(b)}`;
      };
      return {
        ratio: range(min.ratio, max.ratio, value => value.toFixed(3)),
        buff: range(min.buffTimeValue, max.buffTimeValue, value => formatWithThousandSeparators(Math.round(value))),
        teamwork: range(min.teamworkScore, max.teamworkScore, value => value.toFixed(3)),
        tokenCredit:
          min.tokenCredit === max.tokenCredit ? null : `${min.tokenCredit.toFixed(2)}–${max.tokenCredit.toFixed(2)}%`,
        score: range(min.score, max.score, value => formatWithThousandSeparators(value)),
      };
    });

    return {
      devmode,
      contract,
      egg,
      league,
      grade,
      leagueStatus,
      anyPlayerPrivate,
      openings,
      offlineDuration,
      onlineDuration,
      modifiers,
      dayjs,
      formatEIValue,
      formatDuration,
      completionStatusFgColorClass,
      completionStatusBgColorClass,
      eggIconPath,
      eggTooltip,
      max: Math.max,
      grades,
      completionTime,
      isCompleted,
      recentWindowSeconds,
      recentWindowLabel,
      recentWindowOptions: RECENT_WINDOW_OPTIONS,
      onRecentWindowChange,
      expectedTimeToCompleteRecentOfflineAdjusted,
      expectedFinalCompletionDateRecentOfflineAdjusted,
      recentDuration,
      recentContributors,
      recentEggsPerHour,
      scoreForecast,
      scoreDisplay,
      dashboardScoreRangeBasis,
      contributorScoreForecasts,
      formatWithThousandSeparators,
    };
  },
});
</script>
