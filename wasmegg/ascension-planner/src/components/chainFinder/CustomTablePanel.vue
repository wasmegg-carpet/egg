<!--
  The player's custom tables in the Chain Finder (up to MAX_CUSTOM_TABLES in their cloud library): pick one or
  the default table, download / share / remove the one in use, save a table loaded by hand as a new one (or in
  place of one when the library is full), and import one from a share link. Shows nothing for players without a
  cloud library, except a pointer to set one up after loading a table by hand.
-->
<template>
  <div v-if="visible" class="mt-2 space-y-1.5 text-[11px] text-slate-500">
    <!-- Locked: the saved tables are behind the PIN -->
    <CloudPinPrompt v-if="cloud.libraryLocked.value && cloud.state.status !== 'checking'">
      <span class="font-bold text-slate-600">Cloud library:</span>
      <span>enter your PIN to use your saved tables</span>
    </CloudPinPrompt>

    <!-- Open, with saved tables: choose one, and manage the one in use -->
    <div v-if="ready && custom.entries.value.length" class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span class="font-bold text-slate-600">Search with</span>
      <div class="inline-flex flex-wrap rounded-md border border-slate-200 bg-white p-0.5" role="radiogroup" aria-label="Table">
        <button
          class="px-2 py-0.5 rounded font-bold"
          :class="!custom.using.value && !custom.state.handPicked ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:text-slate-700'"
          role="radio"
          :aria-checked="!custom.using.value && !custom.state.handPicked"
          :disabled="!!custom.state.busy"
          @click="custom.useDefault()"
        >
          Default table
        </button>
        <button
          v-for="e in custom.entries.value"
          :key="e.id"
          class="max-w-[16rem] truncate px-2 py-0.5 rounded font-bold"
          :class="custom.using.value?.id === e.id ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:text-slate-700'"
          role="radio"
          :aria-checked="custom.using.value?.id === e.id"
          :disabled="!!custom.state.busy"
          :title="e.name"
          @click="custom.useTable(e.id)"
        >
          {{ chipLabel(e) }}
        </button>
      </div>
      <template v-if="custom.using.value">
        <button
          class="p-1 text-slate-400 hover:text-emerald-700 disabled:opacity-40"
          aria-label="Download"
          v-tippy="'Download this table (.bin.gz)'"
          :disabled="!!custom.state.busy"
          @click="custom.download(custom.using.value.id)"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
        </button>
        <button
          class="p-1 text-slate-400 hover:text-emerald-700 disabled:opacity-40"
          aria-label="Share"
          v-tippy="'Share this table'"
          :disabled="!!custom.state.busy"
          @click="openShare"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
          </svg>
        </button>
        <button
          class="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40"
          aria-label="Remove"
          v-tippy="'Remove this table from your cloud library'"
          :disabled="!!custom.state.busy"
          @click="removing = custom.using.value"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      </template>
    </div>

    <!-- A table put in by hand: offer to keep it -->
    <div v-if="custom.canSavePicked.value" class="flex flex-wrap items-center gap-2">
      <template v-if="ready">
        <button
          class="font-bold text-emerald-700 hover:underline disabled:opacity-40"
          :disabled="!!custom.state.busy"
          @click="custom.full.value ? openReplace() : custom.savePicked()"
        >
          {{ custom.full.value ? 'Replace one of your saved tables with this one' : 'Save this table to your cloud library' }}
        </button>
        <span class="text-slate-400">
          so it's here on every device ({{ custom.entries.value.length }} of {{ MAX_CUSTOM_TABLES }} saved)
        </span>
      </template>
      <span v-else-if="cloud.state.status === 'none'" class="text-slate-400">
        To keep this table on every device, set up a cloud library in the Manual Planner's Plan Library.
      </span>
    </div>

    <p v-if="custom.state.busy === 'saving'" class="text-slate-400">Saving your table…</p>
    <p v-else-if="custom.state.busy === 'loading' && !custom.using.value && custom.entries.value.length" class="text-slate-400">
      Loading your table…
    </p>
    <p v-if="custom.state.error" class="text-red-600">{{ custom.state.error }}</p>
  </div>

  <CloudDialog
    v-if="replacing"
    title="Replace a saved table"
    confirm-label="Replace"
    variant="danger"
    :disabled="!replaceId"
    :busy="custom.state.busy === 'saving'"
    @confirm="replaceConfirmed"
    @cancel="replacing = false"
  >
    <p class="text-sm text-slate-600">
      Your cloud library keeps {{ MAX_CUSTOM_TABLES }} tables. Pick one for
      <span class="font-semibold text-slate-800">{{ custom.state.picked?.name }}</span> to replace, on all your devices:
    </p>
    <TableChoice v-model="replaceId" :entries="custom.entries.value" class="mt-3" />
  </CloudDialog>

  <CloudDialog
    v-if="removing"
    title="Remove a saved table"
    confirm-label="Remove"
    variant="danger"
    :busy="custom.state.busy === 'deleting'"
    @confirm="removeConfirmed"
    @cancel="removing = null"
  >
    <p class="text-sm text-slate-600">
      This removes <span class="font-semibold text-slate-800">{{ removing.name }}</span> from your cloud library, on
      all your devices. Download it first if you want to keep a copy.
    </p>
  </CloudDialog>

  <CloudShareDialog v-if="sharing" :table="sharing" @close="sharing = null" />

  <!-- Opened with a share link to a table -->
  <CloudDialog
    v-if="incomingTable"
    title="Shared table"
    :confirm-label="incomingTable.info ? 'Use it' : ''"
    :cancel-label="incomingTable.info ? 'Not now' : 'Close'"
    :busy="importing"
    :error="importError"
    :disabled="ready && saveImported && custom.full.value && !replaceId"
    @confirm="importShared"
    @cancel="incoming.clear()"
  >
    <div v-if="incomingTable.info" class="space-y-3 text-sm text-slate-600">
      <p>
        Someone shared a Chain Finder table with you:
        <span class="font-semibold text-slate-800">{{ incomingTable.info.name }}</span>
        <template v-if="incomingTable.info.table">
          (start TEs {{ incomingTable.info.table.from }}–{{ incomingTable.info.table.to }}{{ incomingTable.info.table.silo ? ', silo mode' : '' }})</template
        >.
        <template v-if="incomingTable.info.kind === 'once'"> This is a one-time link: once used, it stops working.</template>
      </p>
      <template v-if="ready">
        <label class="flex items-start gap-2 text-xs">
          <input v-model="saveImported" type="checkbox" class="mt-0.5 rounded border-gray-300 text-emerald-600" />
          <span>
            Also save it to your tables{{ custom.full.value ? `, in place of one (you have ${MAX_CUSTOM_TABLES})` : '' }}.
          </span>
        </label>
        <TableChoice v-if="saveImported && custom.full.value" v-model="replaceId" :entries="custom.entries.value" />
      </template>
      <p v-else class="text-xs text-slate-400">
        You can search with it now. To keep it, set up a cloud library in the Manual Planner's Plan Library
        {{ cloud.libraryLocked.value ? '(or open yours with your PIN)' : '' }} first.
      </p>
    </div>
    <p v-else-if="!incoming.state.error" class="text-sm text-slate-600">This share link has expired, was revoked, or was already used.</p>
  </CloudDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { CustomTableEntry } from 'lib/cloud/library';
import { claimTableShare, type SharedTableMeta } from 'lib/cloud/share';
import { useCloudLibrary } from 'lib/planners/composables/useCloudLibrary';
import { useIncomingShare } from 'lib/planners/composables/useIncomingShare';
import CloudDialog from 'ui/components/planners/cloud/CloudDialog.vue';
import CloudPinPrompt from 'ui/components/planners/cloud/CloudPinPrompt.vue';
import CloudShareDialog from 'ui/components/planners/cloud/CloudShareDialog.vue';
import { MAX_CUSTOM_TABLES, useCustomTable } from '@/composables/useCustomTable';
import TableChoice from './TableChoice.vue';

const cloud = useCloudLibrary();
const custom = useCustomTable();
custom.autoLoad();

const ready = computed(() => cloud.state.status === 'ready');
const visible = computed(
  () => cloud.libraryLocked.value || ready.value || (custom.canSavePicked.value && cloud.state.status === 'none') || !!custom.state.error
);

/** A saved table as a picker chip: its TE range, and what it was built for. */
function chipLabel(e: CustomTableEntry): string {
  return [`${e.name.replace(/\.bin(\.gz)?$/, '')}`, `TE ${e.from}–${e.to}`, ...(e.availability ? ['your week'] : []), ...(e.silo ? ['silo'] : [])].join(' · ');
}

/** The oldest saved table: what a replace offers first. */
const oldestId = () => [...custom.entries.value].sort((a, b) => a.savedAt - b.savedAt)[0]?.id ?? '';

const replacing = ref(false);
const replaceId = ref('');
const removing = ref<CustomTableEntry | null>(null);
const sharing = ref<({ name: string; bytes: Uint8Array } & SharedTableMeta) | null>(null);

function openReplace() {
  replaceId.value = oldestId();
  replacing.value = true;
}

async function replaceConfirmed() {
  if (await custom.savePicked(replaceId.value)) replacing.value = false;
}

async function removeConfirmed() {
  const e = removing.value;
  if (e) await custom.remove(e.id);
  removing.value = null;
}

async function openShare() {
  const entry = custom.using.value;
  if (!entry) return;
  const bytes = await custom.customBytes(entry.id);
  if (bytes) sharing.value = { name: entry.name, bytes, from: entry.from, to: entry.to, delivery: entry.delivery, silo: entry.silo };
}

// ---- A table share link ----
const incoming = useIncomingShare(cloud.api);
const incomingTable = computed(() => {
  const s = incoming.state;
  if (!s.link || !s.checked) return null;
  if (s.info && s.info.content !== 'table') return null;
  return { info: s.info };
});
const saveImported = ref(true);
const importing = ref(false);
const importError = ref('');
watch(incomingTable, t => {
  if (t?.info) replaceId.value = oldestId();
});

async function importShared() {
  const info = incomingTable.value?.info;
  if (!info) return;
  importing.value = true;
  importError.value = '';
  try {
    const bytes = await claimTableShare(cloud.api, incoming.state.link);
    if (!bytes) {
      importError.value = 'This share link has expired, was revoked, or was already used.';
      return;
    }
    await custom.pickShared(info.name, bytes);
    if (ready.value && saveImported.value) await custom.savePicked(custom.full.value ? replaceId.value : undefined);
    incoming.clear();
  } catch (err) {
    importError.value = err instanceof Error ? err.message : String(err);
  } finally {
    importing.value = false;
  }
}
</script>
