/**
 * The player's custom Chain Finder tables, kept in their cloud library (lib/cloud, at most MAX_CUSTOM_TABLES):
 * choosing one of them or the default table, saving a table loaded by hand (a file, or a shared link) as a new
 * one or in place of one, downloading one (the plain .bin.gz, as the store's tables download), and removing one.
 */
import { computed, reactive, watch } from 'vue';
import { MAX_CUSTOM_TABLES, type CustomTableEntry } from 'lib/cloud/library';
import { useCloudLibrary } from 'lib/planners/composables/useCloudLibrary';
import { useChainFinderStore } from '@/stores/chainFinder';
import { isTableAvailability } from '@/buildTable/availability';

export { MAX_CUSTOM_TABLES };

/** 'default' for the default table, a custom table's id, or '' for "the newest custom table, if any". */
const PREF_KEY = 'chainFinderTable';
/** The choice before there could be several tables: '0' meant the default table. */
const OLD_PREF_KEY = 'chainFinderUseCustomTable';

function readPref(): string {
  try {
    const pref = localStorage.getItem(PREF_KEY);
    if (pref !== null) return pref;
    return localStorage.getItem(OLD_PREF_KEY) === '0' ? 'default' : '';
  } catch {
    return '';
  }
}

function writePref(value: string): void {
  try {
    localStorage.setItem(PREF_KEY, value);
  } catch {
    // storage blocked: the choice lasts this visit
  }
}

const state = reactive({
  /** What to search with: see PREF_KEY. */
  pref: readPref(),
  /** The custom table last loaded into the Chain Finder (it's in use while the store still shows its label). */
  loadedId: null as string | null,
  /** A table was put in by hand (a file or a shared link); nothing replaces it by itself. */
  handPicked: false,
  /** The table put in by hand: its gzipped bytes and the label it was loaded under, so it can be saved. */
  picked: null as null | { name: string; label: string; bytes: Uint8Array<ArrayBuffer> },
  busy: '' as '' | 'loading' | 'saving' | 'deleting',
  error: '',
});

/** What the Chain Finder shows a custom table as (store.tableSource). */
export function customLabel(entry: CustomTableEntry): string {
  return `Your table: ${entry.name}`;
}

/** The newest of `entries` (by when it was saved), or null. */
function newest(entries: CustomTableEntry[]): CustomTableEntry | null {
  return entries.reduce<CustomTableEntry | null>((a, b) => (!a || b.savedAt > a.savedAt ? b : a), null);
}

/** The custom table the pref picks, or null for the default table. */
export function chosenTable(pref: string, entries: CustomTableEntry[]): CustomTableEntry | null {
  if (pref === 'default') return null;
  return entries.find(e => e.id === pref) ?? newest(entries);
}

/** A table file as stored: gzipped (raw .bin files are gzipped here, as the store's are served). */
async function gzipped(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A copy of the bytes for the search worker (loading hands the buffer over, detaching it). */
const forWorker = (bytes: Uint8Array) => bytes.slice().buffer;

export function useCustomTable() {
  const cloud = useCloudLibrary();
  const store = useChainFinderStore();

  const entries = computed(() => cloud.state.customTables);
  const full = computed(() => entries.value.length >= MAX_CUSTOM_TABLES);
  const entryOf = (id: string | null) => (id ? (entries.value.find(e => e.id === id) ?? null) : null);
  /** The custom table being searched with, or null (the default table, or one put in by hand). */
  const using = computed(() => {
    const e = entryOf(state.loadedId);
    return e && store.tableSource === customLabel(e) ? e : null;
  });
  /** The loaded table is the one put in by hand, read without error: it can be saved. */
  const canSavePicked = computed(
    () => !!state.picked && store.tableStatus === 'ready' && store.tableSource === state.picked.label && !!store.header
  );

  async function run<T>(busy: typeof state.busy, work: () => Promise<T>): Promise<T | undefined> {
    state.busy = busy;
    state.error = '';
    try {
      return await work();
    } catch (err) {
      state.error = err instanceof Error ? err.message : String(err);
      return undefined;
    } finally {
      state.busy = '';
    }
  }

  const missing = () => new Error('That table couldn’t be found in your cloud library.');

  async function loadCustom(e: CustomTableEntry): Promise<void> {
    await run('loading', async () => {
      const bytes = await cloud.loadCustomTable(e.id);
      if (!bytes) throw missing();
      await store.loadExternal(forWorker(bytes), customLabel(e));
      state.loadedId = e.id;
    });
  }

  function choose(pref: string): void {
    state.pref = pref;
    writePref(pref);
    state.handPicked = false;
  }

  async function useTable(id: string): Promise<void> {
    const e = entryOf(id);
    if (!e) return;
    choose(id);
    await loadCustom(e);
  }

  async function useDefault(): Promise<void> {
    choose('default');
    await run('loading', () => store.loadTable());
  }

  /** "Load a table file…": search with it now, and remember it so it can be saved. */
  async function pickFile(file: File): Promise<void> {
    await run('loading', async () => {
      const raw = new Uint8Array(await file.arrayBuffer());
      state.picked = { name: file.name, label: file.name, bytes: await gzipped(raw) };
      state.handPicked = true;
      await store.loadExternal(forWorker(raw), file.name);
    });
  }

  /** Put in a table from a share link: search with it now; it can then be saved like a file. */
  async function pickShared(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const label = `Shared table: ${name}`;
    state.picked = { name, label, bytes };
    state.handPicked = true;
    await store.loadExternal(forWorker(bytes), label);
  }

  /** Save the table put in by hand as a custom table (in place of `replaceId` when given), and search with it. */
  async function savePicked(replaceId?: string): Promise<boolean> {
    const picked = state.picked;
    const header = store.header;
    if (!picked || !header || !canSavePicked.value) return false;
    const availability = isTableAvailability(header.availability) ? header.availability : undefined;
    const saved = await run('saving', () =>
      cloud.saveTable(
        picked.bytes,
        {
          name: picked.name,
          from: header.from,
          to: header.to,
          delivery: (header.delivery ?? []).filter((d): d is string => typeof d === 'string'),
          silo: !!header.deferForEarnings,
          ...(availability ? { availability: { weekly: availability.weekly, timezone: availability.timezone } } : {}),
        },
        replaceId
      )
    );
    if (!saved) return false;
    state.picked = null;
    choose(saved.id);
    await loadCustom(saved);
    return true;
  }

  /** Save a custom table as a file: the plain .bin.gz, readable anywhere a table file is. */
  async function download(id: string): Promise<void> {
    const e = entryOf(id);
    if (!e) return;
    await run('loading', async () => {
      const bytes = await cloud.loadCustomTable(e.id);
      if (!bytes) throw missing();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/gzip' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = e.name.endsWith('.gz') ? e.name : `${e.name.replace(/\.bin$/, '')}.bin.gz`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    });
  }

  /** Remove a custom table. If it was in use, search with the next choice instead (the newest left, or the default). */
  async function remove(id: string): Promise<void> {
    const wasUsing = using.value?.id === id;
    await run('deleting', () => cloud.deleteTable(id));
    if (state.error) return;
    if (state.pref === id) choose('');
    if (!wasUsing) return;
    state.loadedId = null;
    const next = chosenTable(state.pref, entries.value);
    if (next) await loadCustom(next);
    else await run('loading', () => store.loadTable());
  }

  /** A custom table's bytes, for sharing. */
  const customBytes = (id: string) => cloud.loadCustomTable(id);

  /**
   * Search with the chosen custom table by itself when there is one and nothing was put in by hand. Waits for the
   * store's own pick to finish first. Call once, from the component that shows the choice.
   */
  function autoLoad(): void {
    const tried = new Set<string>();
    watch(
      () => [entries.value.map(e => `${e.id}:${e.savedAt}`).join(), state.pref, state.handPicked, store.tableStatus, store.tableSource] as const,
      () => {
        const e = chosenTable(state.pref, entries.value);
        if (!e || state.handPicked || state.busy || using.value?.id === e.id) return;
        // Let the Chain Finder's own pick finish first (it starts when the tab opens); loading over it while it
        // runs lets whichever finishes last win.
        if (store.tableStatus !== 'ready' && store.tableStatus !== 'error') return;
        const key = `${e.id}:${e.savedAt}`;
        if (tried.has(key)) return;
        tried.add(key);
        void loadCustom(e);
      },
      { immediate: true }
    );
  }

  return {
    state,
    entries,
    full,
    using,
    canSavePicked,
    useTable,
    useDefault,
    pickFile,
    pickShared,
    savePicked,
    download,
    remove,
    customBytes,
    autoLoad,
  };
}
