<template>
  <div class="bg-white rounded-xl sm:rounded-2xl p-3.5 sm:p-4 text-slate-900 relative overflow-hidden shadow-md border border-slate-200">
    <!-- Background accents -->
    <div class="absolute -right-20 -top-20 w-64 h-64 bg-indigo-500/5 rounded-full blur-3xl"></div>
    <div class="absolute -left-20 -bottom-20 w-64 h-64 bg-emerald-500/5 rounded-full blur-3xl"></div>

    <div class="relative z-10">
      <div class="flex flex-col gap-2 sm:gap-3 mb-3">
        <div class="flex items-center gap-2.5 sm:gap-3">
          <div class="w-7 h-7 sm:w-8 sm:h-8 bg-gradient-to-br from-indigo-500 to-indigo-600 rounded-lg sm:rounded-xl flex items-center justify-center shadow-md shadow-indigo-100/50 flex-shrink-0">
            <svg class="w-4 h-4 sm:w-5 sm:h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <div>
            <div class="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
              <h3 class="text-base sm:text-lg font-black uppercase tracking-tight text-slate-800 leading-none">
                A{{ index + 1 }} of {{ total }}
                <span v-if="index === 0" class="ml-1 sm:ml-2 text-[8px] sm:text-[10px] font-bold text-slate-400 capitalize opacity-70">
                  — {{ summary.strategyLabel === 'Continue current' ? 'Continue current ascension' : 'Prestige Now' }}
                </span>
              </h3>
              <span v-if="!isEditingEndTime" class="flex items-center gap-1">
                <span class="text-[8px] sm:text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">{{ formatTimeRange(summary.startTime, summary.endTime) }}</span>
                <button
                  v-tippy="hasEndTimeOverride ? 'Edit overridden end time' : 'Override end time'"
                  class="text-slate-300 hover:text-indigo-500 transition-colors flex-shrink-0"
                  @click="startEditingEndTime"
                >
                  <svg class="w-2.5 h-2.5 sm:w-3 sm:h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </button>
                <span
                  v-if="hasEndTimeOverride"
                  class="px-1 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-100 text-[7px] font-black uppercase tracking-wider leading-none"
                >Overridden</span>
                <span
                  v-if="hasLoadoutOverride"
                  v-tippy="'This ascension uses its own artifacts & stones — see Show Details'"
                  class="px-1 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-100 text-[7px] font-black uppercase tracking-wider leading-none flex items-center gap-0.5"
                >
                  <img :src="iconURL('egginc/afx_quantum_metronome_4.png', 32)" class="w-2.5 h-2.5" alt="" />
                  Artifacts
                </span>
              </span>
            </div>

            <!-- Inline end-time override editor -->
            <div v-if="isEditingEndTime" class="flex flex-wrap items-center gap-1.5 mt-1.5">
              <input
                v-model="editEndDate"
                type="date"
                class="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50 bg-white transition-all w-36"
              />
              <input
                v-model="editEndTime"
                type="time"
                class="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:border-indigo-500/50 bg-white transition-all w-28"
              />
              <button
                class="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-black uppercase tracking-wider rounded-lg transition-all"
                @click="saveEndTimeOverride"
              >Save</button>
              <button
                class="px-2 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-500 text-[9px] font-black uppercase tracking-wider rounded-lg transition-all"
                @click="cancelEditingEndTime"
              >Cancel</button>
              <button
                v-if="hasEndTimeOverride"
                class="px-2 py-1 bg-slate-50 hover:bg-rose-50 border border-slate-200/80 hover:border-rose-200/50 text-slate-500 hover:text-rose-600 text-[9px] font-black uppercase tracking-wider rounded-lg transition-all"
                @click="resetEndTimeOverride"
              >Reset to Auto</button>
            </div>
            <div v-if="endTimeEditError" class="text-[8px] sm:text-[9px] font-bold text-rose-500 mt-1">{{ endTimeEditError }}</div>

            <div v-if="displayComparisons.length > 0" class="flex flex-wrap gap-2 mt-1">
              <div v-for="(comp, ci) in displayComparisons" :key="ci"
                class="px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black uppercase tracking-wider flex items-center gap-1 shadow-sm w-fit"
                :class="comp.message ? 'bg-indigo-50 text-indigo-600 border border-indigo-100' : 'bg-emerald-50 text-emerald-600 border border-emerald-100'">
                <svg v-if="!comp.message" class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                </svg>
                <svg v-else class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <template v-if="comp.message">{{ comp.message }}</template>
                <template v-else>{{ comp.daysFaster.toFixed(1) }} days faster than {{ comp.otherPlanLabel }}</template>
              </div>
            </div>
            <div v-if="shiftSavingBadges?.length || checkingAlternatives" class="flex flex-wrap gap-1.5 mt-1">
              <button
                v-for="badge in shiftSavingBadges"
                :key="badge.key"
                type="button"
                v-tippy="badge.active
                  ? 'Go back to the normal build and recalculate the ascensions after this one'
                  : 'Use this route and recalculate the ascensions after this one'"
                class="px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black uppercase tracking-wider flex items-center gap-1 w-fit border transition-colors"
                :class="badge.active
                  ? 'bg-teal-600 text-white border-teal-600 hover:bg-teal-700'
                  : 'bg-teal-50 text-teal-700 border-teal-100 hover:bg-teal-100'"
                @click="emit('setPlanVariant', badge.active ? badge.normalKey : badge.key)"
              >
                <svg v-if="badge.active" class="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                </svg>
                <svg v-else class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 8l4 4m0 0l-4 4m4-4H3" />
                </svg>
                <template v-if="badge.active">
                  Using the {{ ALTERNATIVE_LABELS[badge.key] }}: {{ badge.shiftsSaved }} shift{{ badge.shiftsSaved === 1 ? '' : 's' }} saved
                  ({{ badgeCost(badge) }})
                </template>
                <template v-else>
                  Save {{ badge.shiftsSaved }} shift{{ badge.shiftsSaved === 1 ? '' : 's' }} with a {{ ALTERNATIVE_LABELS[badge.key] }}
                  ({{ badgeCost(badge) }})
                </template>
              </button>
              <span
                v-if="checkingAlternatives"
                class="px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black uppercase tracking-wider w-fit text-slate-400 border border-dashed border-slate-200"
              >Checking shift-saving routes…</span>
            </div>
            <div
              v-if="availabilityAdjustments > 0"
              class="mt-1 px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-black uppercase tracking-wider w-fit bg-amber-50 text-amber-800 border border-amber-200"
              title="Times this ascension waited for your availability schedule (details on each shift)"
            >
              Plan adjusted {{ availabilityAdjustments }}× for availability
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2 flex-wrap ml-[38px] sm:ml-[44px]">
          <button
            @click="isExpanded = !isExpanded"
            class="flex items-center gap-1 px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200/80 hover:border-indigo-200/50 rounded-lg text-[9px] font-black text-slate-500 hover:text-indigo-600 transition-colors uppercase tracking-wider group shadow-sm flex-shrink-0"
          >
            <span>{{ isExpanded ? 'Hide details' : 'View details' }}</span>
            <svg
              class="w-3 h-3 transition-transform duration-500"
              :class="isExpanded ? 'rotate-180' : ''"
              fill="none" stroke="currentColor" viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          <!-- Plan variant dropdown -->
          <div class="relative flex-shrink-0" ref="dropdownRef">
            <button
              @click.stop="isDropdownOpen = !isDropdownOpen"
              class="flex items-center gap-1 px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200/80 hover:border-indigo-200/50 rounded-lg text-[9px] font-black text-slate-500 hover:text-indigo-600 transition-colors uppercase tracking-wider shadow-sm"
            >
              <span>{{ activeVariantShortLabel }}</span>
              <svg class="w-3 h-3 transition-transform duration-200" :class="isDropdownOpen ? 'rotate-180' : ''" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            <div
              v-if="isDropdownOpen"
              class="absolute right-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-lg py-1 min-w-[190px]"
            >
              <div v-for="row in variantRows" :key="row.saleCount" class="flex items-center gap-1 px-1">
                <button
                  class="flex-1 text-left px-2 py-1.5 text-[9px] font-black uppercase tracking-wider transition-colors flex items-center gap-1.5 rounded-lg"
                  :class="
                    (row.plainKey ?? row.tier13Key) === activeVariantKey
                      ? 'bg-indigo-50 text-indigo-600'
                      : 'text-slate-600 hover:bg-slate-50'
                  "
                  @click="selectVariant(row.plainKey ?? row.tier13Key!)"
                >
                  <svg
                    v-if="(row.plainKey ?? row.tier13Key) === activeVariantKey"
                    class="w-2.5 h-2.5 flex-shrink-0"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                  </svg>
                  <span v-else class="w-2.5 flex-shrink-0" />
                  {{ row.saleCount === 0 ? 'Buy-now build' : `${row.saleCount}-sale build` }}{{ row.plainKey ? '' : ' +T13' }}
                </button>
                <!-- Only worth its own toggle when the plain build survived alongside Tier 13 —
                     otherwise Tier 13 is baked into the row above with no non-T13 alternative to pick. -->
                <button
                  v-if="row.tier13Key && row.plainKey"
                  v-tippy="'Also unlocks Tier 13 research'"
                  class="px-1.5 py-1 text-[8px] font-black uppercase tracking-wider rounded-md border transition-colors flex-shrink-0"
                  :class="
                    row.tier13Key === activeVariantKey
                      ? 'bg-amber-50 text-amber-600 border-amber-200'
                      : 'text-slate-400 border-slate-200 hover:bg-slate-50'
                  "
                  @click="selectVariant(row.tier13Key)"
                >
                  T13
                </button>
              </div>

              <!-- Shift-saving routes (simulated after Generate; auto/alternatives.ts) -->
              <template v-if="alternativeRows.length > 0">
                <div class="border-t border-slate-100 my-1" />
                <button
                  v-for="key in alternativeRows"
                  :key="key"
                  class="w-full text-left px-3 py-1.5 text-[9px] font-black uppercase tracking-wider transition-colors flex items-center gap-1.5"
                  :class="activeVariantKey === key ? 'bg-teal-50 text-teal-700' : 'text-slate-600 hover:bg-slate-50'"
                  @click="selectVariant(key)"
                >
                  <svg v-if="activeVariantKey === key" class="w-2.5 h-2.5 flex-shrink-0" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                  </svg>
                  <span v-else class="w-2.5 flex-shrink-0" />
                  {{ ALTERNATIVE_LABELS[key] }}
                </button>
              </template>

              <!-- Continue Ascension (A1 only) -->
              <template v-if="index === 0">
                <div class="border-t border-slate-100 my-1" />
                <span v-if="!continueAvailable" v-tippy="continueDisabledTooltip" class="block">
                  <button
                    disabled
                    class="w-full text-left px-3 py-1.5 text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 opacity-40 cursor-not-allowed text-slate-500"
                  >
                    <span class="w-2.5 flex-shrink-0" />
                    Continue Asc.
                  </button>
                </span>
                <button
                  v-else
                  class="w-full text-left px-3 py-1.5 text-[9px] font-black uppercase tracking-wider transition-colors flex items-center gap-1.5"
                  :class="
                    activeVariantKey === 'continue'
                      ? 'bg-indigo-50 text-indigo-600'
                      : 'text-slate-600 hover:bg-slate-50'
                  "
                  @click="selectVariant('continue')"
                >
                  <svg
                    v-if="activeVariantKey === 'continue'"
                    class="w-2.5 h-2.5 flex-shrink-0"
                    fill="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                  </svg>
                  <span v-else class="w-2.5 flex-shrink-0" />
                  {{ continueButtonLabel }}
                </button>
              </template>
            </div>
          </div>

          <!-- Compare variants -->
          <button
            v-if="variantRows.length > 1 || continueAvailable || alternativeRows.length > 0"
            v-tippy="'Compare all variants side by side'"
            class="flex items-center gap-1 px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200/80 hover:border-indigo-200/50 rounded-lg text-[9px] font-black text-slate-500 hover:text-indigo-600 transition-colors uppercase tracking-wider shadow-sm flex-shrink-0"
            @click="isComparisonOpen = true"
          >
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2"
              />
            </svg>
            Compare
          </button>

          <!-- Save single ascension to library -->
          <button
            @click="emit('saveSingleToLibrary')"
            :disabled="isSavingSingle"
            v-tippy="saveSingleSuccess ? 'Saved to plan library!' : 'Save to plan library'"
            class="flex items-center gap-1 px-2.5 py-1 bg-slate-50 hover:bg-indigo-50 border border-slate-200/80 hover:border-indigo-200/50 rounded-lg text-[9px] font-black text-slate-500 hover:text-indigo-600 transition-colors uppercase tracking-wider shadow-sm flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg v-if="isSavingSingle" class="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            <svg v-else-if="saveSingleSuccess" class="w-3 h-3 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
            </svg>
            <svg v-else class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
            </svg>
            {{ isSavingSingle ? 'Saving...' : saveSingleSuccess ? 'Saved!' : 'Save' }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-4 gap-x-1.5 sm:gap-x-3 gap-y-2 mb-3.5">
        <!-- TE Progress -->
        <div class="space-y-0.5">
          <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-wide flex items-center gap-1 sm:gap-1.5">
            <div class="w-1 h-1 rounded-full bg-emerald-500"></div>
            TE Progress
          </div>
          <div class="flex items-baseline gap-0.5 sm:gap-1.5">
            <span class="text-sm sm:text-xl font-mono-premium font-black text-slate-400">{{ summary.startTE }}</span>
            <svg class="w-1.5 h-1.5 sm:w-3.5 sm:h-3.5 text-slate-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
            <span class="text-base sm:text-2xl font-mono-premium font-black text-emerald-600">{{ summary.endTE }}</span>
          </div>
          <div class="text-[8px] sm:text-[9px] font-black text-emerald-500/80 uppercase tracking-tight mt-0.5">+{{ summary.teGained }}</div>
        </div>

        <!-- Peak ELR -->
        <div class="space-y-0.5">
          <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-wide flex items-center gap-1 sm:gap-1.5">
            <div class="w-1 h-1 rounded-full bg-indigo-500"></div>
            <span class="sm:hidden">Delivery</span><span class="hidden sm:inline">Delivery Rate</span>
          </div>
          <div class="flex items-center gap-0.5 sm:gap-1.5">
            <span class="text-[11px] sm:text-xl font-mono-premium font-black text-indigo-600">{{ formatNumber(summary.maxELR * 3600, 3) }}</span>
            <span class="text-[6px] sm:text-[9px] font-black text-slate-400 uppercase">/HR</span>
          </div>
          <div v-if="summary.alternativeELRs && summary.alternativeELRs.length > 0" class="flex flex-col gap-0.5 mt-0.5">
            <div
              v-for="alt in summary.alternativeELRs"
              :key="alt.label"
              class="flex items-baseline gap-0.5 sm:gap-1"
            >
              <span
                class="text-[7px] sm:text-[10px] font-mono-premium font-bold"
                :class="alt.isActive ? 'text-indigo-500' : 'text-slate-400'"
              >{{ formatNumber(alt.elr * 3600, 3) }}</span>
              <span class="text-[6px] sm:text-[8px] font-black uppercase tracking-wide" :class="alt.isActive ? 'text-indigo-400' : 'text-slate-300'">/hr</span>
              <span class="text-[6px] sm:text-[8px] font-black uppercase tracking-wide" :class="alt.isActive ? 'text-indigo-500' : 'text-slate-400'">{{ alt.label }}<span v-if="alt.isActive"> (used)</span></span>
            </div>
          </div>
        </div>

        <!-- Total Duration -->
        <div class="space-y-0.5">
          <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-wide flex items-center gap-1 sm:gap-1.5">
            <div class="w-1 h-1 rounded-full bg-indigo-600"></div>
            Duration
          </div>
          <div class="flex items-center gap-1 sm:gap-1.5">
            <span class="text-sm sm:text-xl font-mono-premium font-black text-indigo-600">{{ formatDuration(summary.totalDurationSeconds) }}</span>
          </div>
        </div>

        <!-- Longest Single TE Wait -->
        <div v-if="summary.lastTEDurationSeconds > 0" class="space-y-0.5">
          <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-wide flex items-center gap-1 sm:gap-1.5">
            <div class="w-1 h-1 rounded-full bg-indigo-400"></div>
            Last TE Wait
          </div>
          <div class="flex items-center gap-1 sm:gap-1.5">
            <span class="text-sm sm:text-xl font-mono-premium font-black text-indigo-500">{{ formatDuration(summary.lastTEDurationSeconds) }}</span>
          </div>
        </div>
      </div>

      <TimingRiskPanel
        :actions="actions"
        :start-time="summary.startTime"
        :is-buy-now="activeVariantKey.startsWith('buy-now')"
        :input="timingRisk?.input ?? null"
        :unavailable-reason="timingRisk?.reason"
      />

      <!-- Warnings -->
      <div v-if="warnings.length > 0" class="mb-3 space-y-1">
        <div v-for="warning in warnings" :key="warning" 
             class="bg-amber-50 border border-amber-100 rounded-xl px-2.5 py-1.5 flex items-center gap-2 text-amber-600">
          <svg class="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span class="text-[9px] font-black uppercase tracking-wider leading-tight">{{ warning }}</span>
        </div>
      </div>

      <!-- Collapsible Detailed Breakdown Content -->
      <div v-if="isExpanded" class="mt-2.5 border-t border-slate-100 pt-2.5 space-y-2 animate-in fade-in slide-in-from-top-4 duration-500">
        <!-- Artifacts & stones this ascension used, editable as a per-ascension override -->
        <div v-if="loadoutEditorValue" class="bg-slate-50/50 border border-slate-100 rounded-xl p-2 sm:p-3 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <h4 class="text-[9px] font-black text-slate-500 uppercase tracking-widest">Artifacts &amp; Stones</h4>
              <span
                v-if="hasLoadoutOverride"
                class="px-1 py-0.5 rounded bg-amber-50 text-amber-600 border border-amber-100 text-[7px] font-black uppercase tracking-wider leading-none"
              >Overridden</span>
              <span v-else class="text-[8px] font-bold text-slate-400">As used in C1 and H1</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button
                v-if="isLoadoutDirty"
                class="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-black uppercase tracking-wider rounded-lg transition-all"
                @click="emit('overrideLoadout', loadoutEditorValue)"
              >Apply</button>
              <button
                v-if="hasLoadoutOverride"
                class="px-2 py-1 bg-slate-50 hover:bg-rose-50 border border-slate-200/80 hover:border-rose-200/50 text-slate-500 hover:text-rose-600 text-[9px] font-black uppercase tracking-wider rounded-lg transition-all"
                @click="emit('overrideLoadout', null)"
              >Remove override</button>
            </div>
          </div>
          <AutoLoadoutEditor
            v-model="loadoutEditorValue"
            :default-value="loadoutOpeningValue"
            :inventory-delivery="inventoryDelivery"
            reset-label="Undo changes"
            default-label="Was"
            :slot-count="artifactSlotCount(initialStateStore.proPermit)"
          />
        </div>

        <!-- SE Cost & Balance Grid -->
        <div class="grid grid-cols-3 gap-x-1.5 sm:gap-x-4 gap-y-2 bg-slate-50/50 border border-slate-100 rounded-xl p-2 sm:p-3">
          <!-- SE Cost -->
          <div class="space-y-0.5">
            <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-wide flex items-center gap-1 sm:gap-1.5">
              <div class="w-1 h-1 rounded-full bg-rose-500"></div>
              SE Consumed
            </div>
            <div class="flex items-center gap-1 sm:gap-1.5">
              <span class="text-sm sm:text-xl font-mono-premium font-black text-rose-600">{{ formatNumber(summary.totalShiftCost, 3) }}</span>
              <img :src="iconURL('egginc/egg_soul.png', 32)" class="w-3 h-3 sm:w-4 sm:h-4 opacity-80" alt="SE" />
            </div>
          </div>

          <!-- Ending SE Balance -->
          <div class="space-y-0.5">
            <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-wide flex items-center gap-1 sm:gap-1.5">
              <div class="w-1 h-1 rounded-full bg-slate-400"></div>
              Ending SE Balance
            </div>
            <div class="flex items-center gap-1 sm:gap-1.5">
              <span class="text-sm sm:text-xl font-mono-premium font-black" :class="summary.endSoulEggs < 0 ? 'text-rose-600' : 'text-slate-600'">
                {{ formatNumber(summary.endSoulEggs, 3) }}
              </span>
              <img :src="iconURL('egginc/egg_soul.png', 32)" class="w-3 h-3 sm:w-4 sm:h-4 opacity-40" alt="SE" />
            </div>
            <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-tight">shift count: {{ summary.endShiftCount }}</div>
          </div>

          <!-- Total Eggs Delivered -->
          <div class="space-y-0.5">
            <div class="text-[7px] sm:text-[9px] font-black text-slate-400 uppercase tracking-wide flex items-center gap-1 sm:gap-1.5">
              <div class="w-1 h-1 rounded-full bg-slate-400"></div>
              Eggs Delivered
            </div>
            <div class="flex items-center gap-1 sm:gap-1.5">
              <span class="text-sm sm:text-xl font-mono-premium font-black text-slate-600">
                {{ formatNumber(Object.values(summary.eggsDelivered).reduce((s, n) => s + n, 0), 3) }}
              </span>
            </div>
          </div>
        </div>

        <!-- TE Breakdown -->
        <div class="bg-slate-50/50 border border-slate-100 rounded-xl p-2 sm:p-3">
          <div class="grid grid-cols-5 gap-1 sm:gap-2">
            <div v-for="egg in eggs" :key="egg" class="flex flex-col items-center sm:flex-row sm:items-center gap-1 sm:gap-2 bg-white p-1 sm:p-1.5 rounded-lg border border-slate-200/50 shadow-sm">
              <!-- Egg Icon -->
              <div class="w-5 h-5 sm:w-12 sm:h-12 flex-shrink-0 bg-slate-50 rounded-md p-0.5 sm:p-1.5 border border-slate-100 shadow-inner">
                <img :src="iconURL(`egginc/egg_${egg}.png`, 64)" class="w-full h-full object-contain" :alt="egg" />
              </div>

              <div class="space-y-0 sm:space-y-0.5 text-center sm:text-left">
                <!-- TE Count -->
                <div class="flex items-center justify-center sm:justify-start gap-0.5 sm:gap-1">
                  <span class="text-[10px] sm:text-base font-mono-premium font-black text-slate-800 leading-none">
                    {{ summary.finalTE[egg] || 0 }}
                  </span>
                  <span v-if="summary.teEarned[egg]" class="text-[7px] sm:text-[8px] font-black text-emerald-500 leading-none">
                    (+{{ summary.teEarned[egg] }})
                  </span>
                </div>

                <!-- Eggs Delivered -->
                <div class="text-[7px] sm:text-[8px] font-bold text-slate-400 font-mono-premium leading-none">
                  {{ formatNumber(summary.eggsDelivered[egg], 3) }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Shift List -->
        <ShiftSummary
          v-for="(shift, index) in shifts"
          :key="index"
          :title="shift.title"
          :egg="shift.egg"
          :actions="shift.actions"
          :duration="shift.duration"
          :cost="shift.cost"
          :cost-type="shift.costType"
          :start-time="shift.startTime"
          :end-time="shift.endTime"
        />
      </div>
    </div>

    <VariantComparisonModal
      :show="isComparisonOpen"
      :variants="variants"
      :active-variant-key="activeVariantKey"
      :target-t-e="targetTE"
      @close="isComparisonOpen = false"
      @select="onCompareSelect"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { formatNumber, formatDuration, formatUnixToDateInput, formatUnixToTimeInput } from '@/lib/format';
import { getLocalTimestampInTimezone } from 'lib/planners/events';
import { iconURL } from 'lib';
import type { AscensionSummary } from '@/auto/types';
import type { Action } from '@/types/actions/meta';
import type { VirtueEgg } from '@/types';
import VariantComparisonModal from './VariantComparisonModal.vue';
import type { VariantKey, VariantResult } from '@/stores/autoPlanner';
import { ALTERNATIVE_LABELS, isAlternativeKey, type AlternativeKey } from '@/auto/alternativeKeys';
import type { ShiftSavingBadge } from '@/auto/useAscensionGenerator';
import ShiftSummary from './ShiftSummary.vue';
import TimingRiskPanel from './TimingRiskPanel.vue';
import type { TimingRiskInput } from '@/auto/timingRisk';
import AutoLoadoutEditor from './AutoLoadoutEditor.vue';
import { useInitialStateStore } from '@/stores/initialState';
import { continueLabel } from '@/auto/buildStep';
import { countAvailabilityHolds } from '@/lib/availability/actions';
import { artifactSlotCount } from '@/lib/artifacts/calculator';
import {
  cloneLoadoutInputs,
  extractUsedLoadout,
  loadoutInputsEqual,
  type AutoLoadoutInputs,
  type DeliveryInputs,
} from '@/auto/loadout';

const initialStateStore = useInitialStateStore();

const props = defineProps<{
  /** Shift-saving routes for this ascension (useAscensionGenerator `bestResults`). */
  shiftSavingBadges?: ShiftSavingBadge[];
  /** What "Analyze timing risk" reruns, or why it can't (useAscensionGenerator `timingRiskFor`). */
  timingRisk?: { input: (() => TimingRiskInput) | null; reason?: string };
  /** True while this ascension's shift-saving routes are being simulated. */
  checkingAlternatives?: boolean;
  summary: AscensionSummary & {
    comparison?: {
      daysFaster: number;
      otherPlanLabel: string;
      message?: string;
    };
    alternativeELRs?: {
      elr: number;
      label: string;
      isActive: boolean;
    }[];
  };
  actions: Action[];
  index: number;
  total: number;
  targetTE: number | null;
  variants: Partial<Record<VariantKey, VariantResult>>;
  activeVariantKey?: VariantKey;
  result3SkippedReason?: string;
  isSavingSingle?: boolean;
  saveSingleSuccess?: boolean;
  /** IANA timezone name, same one the initial Start Time form (`SchedulingInputs.vue`) uses — the
   * end-time editor below reads and writes through this same timezone so an edited value lines up
   * with what the user typed for the plan's start. */
  timezone: string;
  /** True when this ascension already has a user-set end-time override active (`autoPlannerStore.endTimeOverrides`). */
  hasEndTimeOverride?: boolean;
  /** The artifact/stone inputs this ascension ran with: its override if it has one, else the setup form's. */
  loadoutInputs?: AutoLoadoutInputs | null;
  /** True when this ascension has its own artifact/stone override (`autoPlannerStore.loadoutOverrides`). */
  hasLoadoutOverride?: boolean;
  /** The inventory's `auto` delivery inputs, so a fixed delivery set can switch back to them. */
  inventoryDelivery?: DeliveryInputs | null;
}>();

/** Holds for the player's schedule in this ascension (lib/availability). */
const availabilityAdjustments = computed(() => countAvailabilityHolds(props.actions));

const emit = defineEmits<{
  (e: 'setPlanVariant', variant: VariantKey): void;
  (e: 'saveSingleToLibrary'): void;
  /** Sets (a finite unix timestamp) or clears (`null`) this ascension's end-time override. */
  (e: 'overrideEndTime', endTime: number | null): void;
  /** Sets (inputs) or removes (`null`) this ascension's artifact/stone override. */
  (e: 'overrideLoadout', inputs: AutoLoadoutInputs | null): void;
}>();

// --- Artifacts & stones ---
// The editor opens on what this ascension really equipped (C1's earnings set, H1's delivery set) —
// or on its override, when it has one. Edits stay local until Apply.
const usedLoadout = computed(() =>
  props.loadoutInputs ? extractUsedLoadout(props.actions, props.loadoutInputs) : null
);

const loadoutOpeningValue = computed<AutoLoadoutInputs | null>(() => {
  if (!props.loadoutInputs) return null;
  return props.hasLoadoutOverride ? cloneLoadoutInputs(props.loadoutInputs) : usedLoadout.value!;
});

const loadoutEditorValue = ref<AutoLoadoutInputs | null>(null);
watch(
  loadoutOpeningValue,
  value => {
    loadoutEditorValue.value = value ? cloneLoadoutInputs(value) : null;
  },
  { immediate: true }
);

const isLoadoutDirty = computed(
  () => !!loadoutEditorValue.value && !loadoutInputsEqual(loadoutEditorValue.value, loadoutOpeningValue.value)
);

const isExpanded = ref(false);
const isDropdownOpen = ref(false);
const isComparisonOpen = ref(false);
const dropdownRef = ref<HTMLElement | null>(null);

const isEditingEndTime = ref(false);
const editEndDate = ref('');
const editEndTime = ref('');
const endTimeEditError = ref('');

const startEditingEndTime = () => {
  editEndDate.value = formatUnixToDateInput(props.summary.endTime, props.timezone);
  editEndTime.value = formatUnixToTimeInput(props.summary.endTime, props.timezone);
  endTimeEditError.value = '';
  isEditingEndTime.value = true;
};

const cancelEditingEndTime = () => {
  isEditingEndTime.value = false;
  endTimeEditError.value = '';
};

const saveEndTimeOverride = () => {
  if (!editEndDate.value || !editEndTime.value) {
    endTimeEditError.value = 'Enter both a date and a time.';
    return;
  }
  const newEndTime = getLocalTimestampInTimezone(editEndDate.value, editEndTime.value, props.timezone);
  if (newEndTime <= props.summary.startTime) {
    endTimeEditError.value = "End time must be after this ascension's own start time.";
    return;
  }
  emit('overrideEndTime', newEndTime);
  isEditingEndTime.value = false;
  endTimeEditError.value = '';
};

const resetEndTimeOverride = () => {
  emit('overrideEndTime', null);
  isEditingEndTime.value = false;
  endTimeEditError.value = '';
};

const handleClickOutside = (e: MouseEvent) => {
  if (dropdownRef.value && !dropdownRef.value.contains(e.target as Node)) {
    isDropdownOpen.value = false;
  }
};
onMounted(() => document.addEventListener('click', handleClickOutside));
onBeforeUnmount(() => document.removeEventListener('click', handleClickOutside));

// The variant key that actually produced `props.summary` — passed down from `bestResults`
// (`useAscensionGenerator.ts`) rather than re-derived by string-matching `strategyLabel`, which can't
// distinguish e.g. a 3-sale-tier13 build from a 1-sale one.
const activeVariantKey = computed(() => props.activeVariantKey ?? 'continue');

const activeVariantShortLabel = computed(() => {
  if (activeVariantKey.value === 'continue') return continueLabel(props.variants.continue?.summary.continueFromStep);
  if (isAlternativeKey(activeVariantKey.value)) return ALTERNATIVE_LABELS[activeVariantKey.value];
  return activeVariantKey.value.replace('-tier13', '+T13');
});

// One row per sale count that has either variant present. The plain (non-Tier-13) variant is NOT
// guaranteed whenever the Tier-13 one is: runC3Variants (auto/shifts/c3.ts) skips computing the
// plain sibling once a Tier-13 attempt for that sale count succeeds, since it would always lose the
// comparison anyway — so a sale count can appear with only its `-tier13` key present.
const variantRows = computed(() => {
  const rows: { saleCount: number; plainKey?: VariantKey; tier13Key?: VariantKey }[] = [];
  // 0 = the buy-now build (the rest bought at full price, before the sale).
  for (const saleCount of [0, 1, 2, 3] as const) {
    const plainKey: VariantKey = saleCount === 0 ? 'buy-now' : `${saleCount}-sale`;
    const tier13Key: VariantKey = saleCount === 0 ? 'buy-now-tier13' : `${saleCount}-sale-tier13`;
    const hasPlain = !!props.variants[plainKey];
    const hasTier13 = !!props.variants[tier13Key];
    if (!hasPlain && !hasTier13) continue;
    rows.push({ saleCount, plainKey: hasPlain ? plainKey : undefined, tier13Key: hasTier13 ? tier13Key : undefined });
  }
  return rows;
});

const continueAvailable = computed(() => !!props.variants.continue);
const continueButtonLabel = computed(() =>
  continueLabel(props.variants.continue?.summary.continueFromStep, 'Continue Asc.')
);

const continueDisabledTooltip = computed(() => {
  if (props.result3SkippedReason === 'startTimeTooFar') {
    return 'Start time must be within 1 hour of now to use Continue Ascension';
  }
  if (props.result3SkippedReason === 'notOnVirtueEgg') {
    return 'Your farm is not on a virtue egg, so there is no ascension to continue';
  }
  return 'No farm backup loaded — upload a backup to use Continue Ascension';
});

const selectVariant = (variant: VariantKey) => {
  isDropdownOpen.value = false;
  emit('setPlanVariant', variant);
};

// The modal is an alternate view onto the same picking mechanism as the dropdown, not a second
// source of truth — selecting a row calls the exact same emit.
const onCompareSelect = (variant: VariantKey) => {
  isComparisonOpen.value = false;
  emit('setPlanVariant', variant);
};
const eggs: VirtueEgg[] = ['curiosity', 'integrity', 'humility', 'resilience', 'kindness'];

// --- Shift-saving routes ---
/** The shift-saving routes this ascension has (simulated after Generate), for the build dropdown. */
const alternativeRows = computed(() =>
  (['twoC', 'deliveryFirst'] as AlternativeKey[]).filter(key => !!props.variants[key])
);
/** "1d 3h slower", "45m slower", "same time" (under a minute), or "2h faster" against an override. */
const formatSlower = (seconds: number) =>
  Math.abs(seconds) < 60 ? 'same time' : `${formatSpan(seconds)} ${seconds > 0 ? 'slower' : 'faster'}`;
/** The size of a time difference: "1d 3h", "2h 5m", "45m". */
const formatSpan = (seconds: number) => {
  const total = Math.round(Math.abs(seconds) / 60);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
};
/** What a route costs: time to the target TE, or under an end-time override the TE (else the laying)
 *  it is short by then. */
const badgeCost = (badge: ShiftSavingBadge) => {
  if (!badge.atDeadline) return formatSlower(badge.secondsSlower);
  const { teFewer, layingBehindSeconds } = badge.atDeadline;
  if (teFewer !== 0) return `${Math.abs(teFewer)} TE ${teFewer > 0 ? 'less' : 'more'}`;
  if (Math.abs(layingBehindSeconds) < 60) return 'same TE';
  return `same TE, ${formatSpan(layingBehindSeconds)} of laying ${layingBehindSeconds > 0 ? 'behind' : 'ahead'}`;
};

const displayComparisons = computed(() => {
  const comparison = props.summary.comparison;
  if (!comparison) return [];
  if (comparison.message || comparison.daysFaster > 0.01) return [comparison];
  return [];
});

const warnings = computed(() => {
  const list: string[] = [];
  if (props.summary.endSoulEggs < 0) {
    list.push('Soul Egg balance will go negative. You may not be able to afford all shifts.');
  }
  if (props.summary.endTE < props.summary.startTE + 1) {
    list.push('No TE gained during this ascension. Goal may be unreachable or already met.');
  }
  return list;
});

/** An auto planner build's steps in order, for numbering a continued build's visits. */
const BUILD_STEP_ORDER = ['C1', 'K1', 'I1', 'C2', 'K2', 'R1', 'C3'] as const;
const STEP_EGG: Record<string, VirtueEgg> = { C: 'curiosity', K: 'kindness', I: 'integrity', R: 'resilience' };

interface ShiftGroup {
  title: string;
  egg: VirtueEgg;
  actions: Action[];
  duration: number;
  cost: number;
  costType: 'SE' | 'Virtue';
  startTime: number;
  endTime: number;
}

const shifts = computed(() => {
  const actions = props.actions;
  const ascStartTime = props.summary.startTime;
  const shifts: ShiftGroup[] = [];
  let absoluteTime = ascStartTime;

  const startEgg = (actions[0]?.type === 'start_ascension' && actions[0]?.payload?.initialEgg) || 'curiosity';

  // Titles are the egg's first letter plus how many times this ascension has visited that egg
  // (the starting egg counts as visit 1) — e.g. C1, K1, I1, C2, K2, I2, R1 for a two-round opening.
  const visitCounts: Partial<Record<string, number>> = {};
  // A continued build starts part-way through: count the visits before its step, so the first group is
  // titled with the step the farm is on (C2, K2, ...) and later ones number on from there.
  const continued = props.summary.continueFromStep;
  if (continued) {
    for (const step of BUILD_STEP_ORDER.slice(0, BUILD_STEP_ORDER.indexOf(continued))) {
      const egg = STEP_EGG[step[0]];
      visitCounts[egg] = (visitCounts[egg] || 0) + 1;
    }
  }
  const visitTitle = (egg: string) => {
    const count = (visitCounts[egg] || 0) + 1;
    visitCounts[egg] = count;
    return `${egg.charAt(0).toUpperCase()}${count} Shift`;
  };

  let currentShift: ShiftGroup = {
    title: visitTitle(startEgg),
    egg: startEgg,
    actions: [],
    duration: 0,
    cost: 0,
    costType: 'SE',
    startTime: absoluteTime,
    endTime: absoluteTime,
  };

  for (const action of actions) {
    // Bookkeeping the player never does (a continued build recording the gear already on).
    if (action.internal) continue;
    if (action.type === 'shift') {
      if (currentShift.actions.length > 0) {
        currentShift.endTime = absoluteTime;
        shifts.push(currentShift);
      }
      const nextEgg = action.payload.toEgg;
      const title = visitTitle(nextEgg);

      currentShift = {
        title: title,
        egg: nextEgg,
        actions: [action],
        duration: 0,
        cost: action.cost || 0,
        costType: 'SE',
        startTime: absoluteTime,
        endTime: absoluteTime,
      };
    } else {
      currentShift.actions.push(action);
      if (action.type.startsWith('wait_')) {
        const payload = action.payload as { totalTimeSeconds?: number; timeSeconds?: number };
        const dt = action.totalTimeSeconds || payload.totalTimeSeconds || payload.timeSeconds || 0;
        currentShift.duration += dt;
        absoluteTime += dt;
      }
    }
  }

  if (currentShift.actions.length > 0) {
    currentShift.endTime = absoluteTime;
    shifts.push(currentShift);
  }

  return shifts;
});

const formatTimeRange = (start: number, end: number) => {
  // `Math.round`, not a bare `new Date(...)` — see `secondsToDate`'s doc comment (lib/format.ts):
  // `start`/`end` (an ascension's `summary.startTime`/`endTime`) are sums of hundreds of accumulated
  // purchase/wait durations and routinely land a sub-microsecond residue short of a whole second
  // even when "really" exactly on a boundary.
  const s = new Date(Math.round(start * 1000));
  const e = new Date(Math.round(end * 1000));

  const options: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    // Without this, `toLocaleString` falls back to the browser's own local timezone rather than the
    // plan's configured one (`props.timezone`, the same zone the Start Time form and the end-time
    // editor both read/write through) — whenever those two differ, this display and the editor it
    // opens would silently disagree by the zones' offset.
    timeZone: props.timezone,
  };

  return `${s.toLocaleString('en-US', options)} — ${e.toLocaleString('en-US', options)}`;
};
</script>

<style scoped>
.font-mono-premium {
  font-family: 'JetBrains Mono', 'Roboto Mono', monospace;
}
</style>
