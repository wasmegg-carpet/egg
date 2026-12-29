<template>
  <div class="bg-white dark:bg-gray-800 shadow overflow-hidden ultrawide:rounded-lg">
    <div
      class="px-4 sm:px-6 py-3 text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-700 text-sm font-medium flex items-center justify-between"
    >
      <span>
        Access personal dashboard
        <sup
          v-if="onboarding"
          class="inline-flex items-center pl-0.5 text-green-500 animate-bounce"
          :style="{ fontSize: '0.625rem', lineHeight: '0.75rem' }"
        >
          NEW
        </sup>
      </span>
      <button
        type="button"
        class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 focus:outline-none"
        :aria-label="collapsed ? 'Expand' : 'Collapse'"
        @click="toggleCollapse"
      >
        <svg
          class="w-4 h-4 transition-transform"
          :class="{ 'rotate-180': !collapsed }"
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fill-rule="evenodd"
            d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
            clip-rule="evenodd"
          />
        </svg>
      </button>
    </div>
    <div v-show="!collapsed" class="border-t border-gray-200 dark:border-gray-700 px-4 sm:px-6 py-3">
      <p v-if="!isDashboard" class="text-xs text-gray-900 dark:text-gray-100 mb-2">
        Enter your ID to access a personal dashboard where the status of all your contracts, including solos and
        not-yet-joined-coops, are shown in one place. Bookmark your dashboard page to check on all your contracts at any
        time.
      </p>

      <span class="flex">
        <form
          class="relative sm:max-w-xs flex items-stretch flex-grow focus-within:z-10"
          :class="onboarding ? 'border border-green-500 rounded-md' : null"
          :style="onboarding ? { animation: 'glowing 2s ease-in-out infinite' } : undefined"
          @submit="
            $event.preventDefault();
            submit();
          "
        >
          <base-input
            id="user_id"
            v-model="displayValue"
            name="user_id"
            type="text"
            :readonly="!editing"
            class="appearance-none block w-full px-3 py-2 text-base border border-gray-300 rounded-l-md shadow-sm placeholder-gray-400 focus:outline-none focus:ring-green-500 focus:border-green-500 sm:text-sm text-gray-900 dark:text-gray-100 dark:bg-gray-700 dark:border-gray-500"
            :class="{ 'cursor-pointer': !editing && activeEid }"
            :title="!editing && activeEid ? 'Click to reveal/edit the EID' : undefined"
            placeholder="User ID"
            spellcheck="false"
            autocapitalize="off"
            @focus="onFocus"
            @blur="onBlur"
          />
          <button
            type="submit"
            class="-ml-px relative inline-flex items-center space-x-2 px-3 py-2 border border-gray-300 dark:border-gray-500 rounded-r-md bg-blue-600 hover:bg-blue-700 !duration-0 focus:outline-none disabled:opacity-50"
            :class="{ 'cursor-not-allowed': !submittable }"
            :disabled="!submittable"
            :title="!editing && activeEid ? 'Reload' : undefined"
            @mousedown.prevent
          >
            <svg class="h-4 w-4 text-white" viewBox="0 0 20 20" fill="currentColor">
              <path
                fill-rule="evenodd"
                d="M10.293 3.293a1 1 0 011.414 0l6 6a1 1 0 010 1.414l-6 6a1 1 0 01-1.414-1.414L14.586 11H3a1 1 0 110-2h11.586l-4.293-4.293a1 1 0 010-1.414z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
        </form>
        <base-info
          v-tippy="{
            content: `The ID asked for here is the unique ID used by Egg, Inc.\'s server to identify your account. You can find it in <span class='text-blue-300'>game screen -> nine dots menu -> Settings -> Privacy & Data, at the very bottom</span>. It should look like EI1234567890123456. Your old game services ID prior to the Artifact Update does not work here. Also note that the ID is case-sensitive.`,
            allowHTML: true,
          }"
          class="w-5 h-5 ml-2 self-center"
        />
      </span>

      <div v-if="eids.size > 1" class="mt-3">
        <div class="text-xs text-gray-900 dark:text-gray-100 mb-1">Recent IDs:</div>
        <div class="flex flex-wrap gap-2">
          <span
            v-for="[eid, entry] in eids"
            :key="eid"
            class="inline-flex items-center px-2 py-1 rounded-full border text-xs"
            :class="
              eid === activeEid
                ? 'bg-blue-100 dark:bg-blue-900 border-blue-400 dark:border-blue-500 text-gray-900 dark:text-gray-100'
                : 'bg-gray-200 dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-200'
            "
          >
            <button
              type="button"
              class="mr-1 text-gray-400 hover:text-blue-500 focus:outline-none"
              aria-label="Edit name"
              @click="eidsStore.editName(eid, entry.nickname)"
            >
              ✎
            </button>
            <button
              type="button"
              class="hover:underline mr-1"
              style="text-decoration-thickness: 1.5px"
              @click="loadEid(eid)"
            >
              {{ eidsStore.displayName(eid) }}
            </button>
            <button
              type="button"
              class="ml-1 text-gray-400 hover:text-red-500 focus:outline-none"
              aria-label="Remove"
              @click="eidsStore.removeEid(eid)"
            >
              &times;
            </button>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  checkIfShouldOnboardUserDashboardFeature,
  getSavedPlayerID,
  savePlayerID,
  getLocalStorage,
  setLocalStorage,
} from '@/lib';
import BaseInfo from 'ui/components/BaseInfo.vue';
import BaseInput from 'ui/components/BaseInput.vue';
import { useEidInput } from 'ui/composables/eid_input';
import { PlayerIdSchema } from 'lib/schema';

const COLLAPSE_RECENT_EIDS_LOCALSTORAGE_KEY = 'collapseRecentEids';

export default defineComponent({
  components: {
    BaseInfo,
    BaseInput,
  },
  emits: {
    submit: (_userId: string) => true,
  },
  setup(_, { emit }) {
    const router = useRouter();
    const onboarding = checkIfShouldOnboardUserDashboardFeature();
    const collapsed = ref(getLocalStorage(COLLAPSE_RECENT_EIDS_LOCALSTORAGE_KEY) === 'true');

    const { eidsStore, eids, activeEid, editing, displayValue, submittable, onFocus, onBlur, resolveSubmit, commit } =
      useEidInput(getSavedPlayerID() || '');

    const isDashboard = computed(() => {
      const name = router.currentRoute.value.name;
      return name === 'dashboard' || name === 'dashboard-legacy';
    });

    const load = (eid: string) => {
      const trimmedUserId = eid.trim();
      if (!PlayerIdSchema.safeParse(trimmedUserId).success) {
        return;
      }
      savePlayerID(trimmedUserId); // also adds the EID to the recent-IDs store
      commit(trimmedUserId);
      emit('submit', trimmedUserId);
      // Only navigate if not already on dashboard
      if (router.currentRoute.value.name !== 'dashboard' && router.currentRoute.value.name !== 'dashboard-legacy') {
        router.push({ name: 'dashboard' });
      }
    };

    // The arrow submits the typed EID (or reloads the active player in display
    // mode).
    const submit = () => {
      load(resolveSubmit());
    };

    // Clicking a recent-ID pill loads that player.
    const loadEid = (eid: string) => {
      load(eid);
    };

    const toggleCollapse = () => {
      collapsed.value = !collapsed.value;
      setLocalStorage(COLLAPSE_RECENT_EIDS_LOCALSTORAGE_KEY, collapsed.value);
    };

    return {
      onboarding,
      isDashboard,
      activeEid,
      editing,
      displayValue,
      onFocus,
      onBlur,
      submittable,
      submit,
      loadEid,
      eids,
      eidsStore,
      collapsed,
      toggleCollapse,
    };
  },
});
</script>

<style>
@keyframes glowing {
  50% {
    box-shadow: 0 0 0.4rem 0.1rem #10b981;
  }
}
</style>
