/**
 * Chain Finder state: the target (a TE, or the highest TE by a date), where the plan starts, the
 * precomputed table and the last answer. Its own store, like the Table Builder's, so an answer stays
 * put when the user switches tabs.
 *
 * The search itself runs on one Web Worker (workers/chainFinder.worker.ts) that keeps the table.
 */
import { compileTableAvailability, scheduleOfTable, type TableAvailability } from '@/buildTable/availability';
import { useAvailabilityStore } from '@/stores/availability';
import { compileAvailability, type AvailabilitySchedule, type DateOverlay } from '@/lib/availability/schedule';
import { HOURS_HORIZON_DAYS, WEEK_HOURS } from '@/lib/availability/localTime';
import { mergeBlocked } from '@/lib/availability/spans';
import { defineStore } from 'pinia';
import { computed, markRaw, ref, shallowRef, watch } from 'vue';
import { useInitialStateStore } from '@/stores/initialState';
import { canonicalDelivered, EGG_ORDER } from '@/lib/chainFinder/precomputedLeg';
import {
  type Blocked,
  type FindOptions,
  type ForcedFirst,
  type FoundRoutes,
  type Route,
  MIN_LEG_SECONDS,
  nextHour,
  USEFUL_STOP_MAX,
} from '@/lib/chainFinder/routeFinder';
import { chainGaps, type SpaceFilter } from '@/lib/chainFinder/chainSpace';
import type { TableHeader } from '@/lib/chainFinder/table';
import { tableHeaderWarnings } from '@/buildTable/header';
import { readTable } from '@/lib/chainFinder/table';
import {
  fetchCatalog,
  deliveryCoreKey,
  findDeliveryTable,
  findTable,
  maxedTable,
  tableUrl,
  TABLE_STORE,
} from '@/lib/chainFinder/tableCatalog';
import { describeTableArtifacts, tableArtifacts } from '@/lib/chainFinder/tableArtifacts';
import { fetchTableBytes, isTableStall } from '@/lib/chainFinder/tableFetch';
import { backupGearContext, gearChanges, gearStamp, gearTableNames, tableName } from '@/lib/chainFinder/tableGear';
import { instantDeliveryScale } from '@/lib/chainFinder/deliveryScale';
import { compareDeliveryStones, storeTableImperfect } from '@/lib/chainFinder/deliveryStones';
import { colleggtibleChanges as colleggtibleChangesSince } from '@/lib/chainFinder/colleggtibleChanges';
import { simChangesSince } from '@/lib/chainFinder/simChanges';
import { fetchOneDayBuilds, oneDaySetFor, oneDayStale, oneDayTarget, type OneDayBuilds } from '@/lib/chainFinder/oneDayBuilds';
import { getArtifact, getOptimalEarningsSet } from '@/lib/artifacts';
import { readCurrentAscension, type CurrentAscension } from '@/lib/chainFinder/currentAscension';
import type { BuildStep } from '@/auto/buildStep';
import type { ContinueBuildInput } from '@/lib/chainFinder/continueBuilds';
import type { BuildParams } from '@/lib/chainFinder/precomputedLeg';
import type { ContinueBuildRequest, ContinueBuildResponse } from '@/workers/continueBuild.worker';
import {
  chainFinderLoadout,
  chainFinderLoadoutFromBackup,
  deliveryMatchesTable,
  earningsShift as earningsShiftOf,
} from '@/lib/chainFinder/earningsShift';
import {
  cloneLoadoutInputs,
  loadoutInputsEqual,
  seedFixedDeliveryFromAuto,
  type AutoLoadoutInputs,
} from '@/auto/loadout';
import { maxedLoadoutInputs } from '@/buildTable/maxedAccount';
import { TABLE_BUILDER_MIN_TE } from '@/stores/tableBuilder';
import { parseVirtueProgress } from '@/lib/backupVirtue';
import { fetchPlayerBackup } from 'lib/planners/modes/fetchBackup';
import { resolveFetchablePlayerId } from '@/lib/modes/utils';
import type { ei } from 'lib';
import { countTEThresholdsPassed } from '@/lib/truthEggs';
import { getLocalTimestampInTimezone, PACIFIC_TIMEZONE } from 'lib/planners/events';
import { formatUnixToDateInput, formatUnixToTimeInput } from '@/lib/format';
import type { ChainFinderRequest, ChainFinderResponse, SpaceSummary } from '@/workers/chainFinder.protocol';

export type ChainFinderTargetMode = 'te' | 'date';
export type StartMode = 'now' | 'hypothetical';

/** The highest TE there is, and By a date's target. */
export const MAX_TE = 490;
/** Most ascensions a route may have (AutoAutoAP's MAX_ASCENSIONS). */
export const MAX_ASCENSIONS = 12;
/** The maxed table built by scripts/buildTable.ts, served by the ap-table-store Worker (the plain
 *  name: tableFetch.ts tries the `.gz` first). Only used when the catalog itself cannot be read. */
export const DEFAULT_TABLE_URL = `${TABLE_STORE}/tables/table.bin`;
/** Where gear tables end and the maxed table takes over: from there it is exact for any gear on the
 *  board (AutoAutoAP's GEAR_TABLE_TO). */
export const GEAR_TABLE_TO = 340;

/**
 * The TE a player reaches a one-day build at (lib/chainFinder/oneDayBuilds.ts): `te` with their
 * earnings artifacts, `base` the TE on perfect ones, and where it came from: the store's simulated
 * answer for their delivery set ('file'), or the loaded table's Friday 9:00 column ('table').
 */
export interface OneDayGoal {
  te: number;
  base: number;
  shift: number;
  source: 'file' | 'table';
}

/** The next July 14th, 9:00 AM in Los Angeles, as a unix second. */
export function defaultDeadline(now = Date.now() / 1000): number {
  const year = Number(formatUnixToDateInput(now, PACIFIC_TIMEZONE).slice(0, 4));
  const at = (y: number) => getLocalTimestampInTimezone(`${y}-07-14`, '09:00', PACIFIC_TIMEZONE);
  return at(year) > now ? at(year) : at(year + 1);
}

/** The answer and what it was asked for, so the results keep showing the question they answer. */
export interface InstantAnswer {
  found: FoundRoutes;
  /** The loaded table's week (header `availability`) when it was built for one: the Auto planner gets it with
   *  the route (lib/chainFinder/autoPlannerHandoff.ts `handoffSchedule`). */
  tableWeek?: TableAvailability;
  ms: number;
  mode: ChainFinderTargetMode;
  startTE: number;
  start: number;
  final: number;
  deadline?: number;
  /** The time zone the answer's dates are shown in. */
  timezone: string;
  /** A hypothetical start (a chosen TE and moment), not the save right now. */
  hypothetical: boolean;
  /** Hypothetical with only a TE or only a date: the save's ascension in progress continued to that
   *  TE, or until that moment, then a prestige (`FindOptions.forced`). */
  forced?: ForcedFirst;
  /** A forced date with no ascension in progress to continue: the first prestige is then, not now. */
  laterPrestige?: boolean;
  /** The ascension in progress the routes start from (continued, or ended by prestiging now), or null. */
  inProgress: { claimedTE: number; buildStep?: BuildStep | null } | null;
  /** The filter the search ran with (`blockFilters`): the player's dates' key. */
  blocks: BlockFilters;
  /** Prestiges could wait for eggs (`waitForEggs`). */
  waitForEggs: boolean;
  /** Eggs delivered per egg (EGG_ORDER) at the start: the save's, or the table's share of `startTE`. */
  startDelivered: number[];
  /** The table was built in silo mode (its header's `deferForEarnings`). */
  siloMode: boolean;
  /** Clothed TE the save's earnings artifacts are below the table's: the table was read that much lower,
   *  rounded down (lib/chainFinder/earningsShift.ts). Every TE in the routes is the real one. */
  earningsShift: number;
  /** What the worker was asked, for Chain comparison to price other plans the same way. */
  options: Omit<FindOptions, 'onProgress'>;
}

/** A day at least one prestige should fall near: YYYY-MM-DD in the answer's zone, and how many days
 *  either side count. */
export interface PrestigeWindow {
  date: string;
  days: number;
}

/** Chain comparison's filters, as the page edits them. */
export interface ExplorerFilter {
  /** Most days slower than the explored route (as found, waits and all). */
  slackDays: number;
  /** TE between prestiges (chainSpace.ts `chainGaps`: the final ascension left out). */
  minGap: number;
  maxGap: number;
  windows: PrestigeWindow[];
}

/** Chains are listed once no more than this many match. */
export const SHOW_LIMIT = 1000;
/** Days slower than the fastest chain, to start with. */
export const DEFAULT_SLACK_DAYS = 2;

/** Chain comparison: every chain like one of the answer's routes, filtered down (chainSpace.ts). */
export interface Comparison {
  route: Route;
  filter: ExplorerFilter;
  /** Finding the chains ('finding'), or filtering them ('ready'). */
  status: 'finding' | 'ready' | 'error';
  progress: { stage: 'bound' | 'chains' | 'waits'; done: number; of: number } | null;
  space: SpaceSummary | null;
  /** Chains the filters let through, and those chains (no waits) once no more than SHOW_LIMIT. */
  matches: number | null;
  routes: Route[] | null;
  /** The same chains with their waits for eggs, once worked out. */
  waited: Route[] | null;
  waits: 'none' | 'running' | 'done';
  /** The worker's milliseconds per chain's waits: how many it will do at once. */
  perWait: number;
  error: string;
}

/** What the date filter is set to: the player's dates (stores/availability.ts) as a key, '' when off or
 *  none. Compared to tell whether an answer is out of date. (The table's week is part of the table.) */
export interface BlockFilters {
  availability: string;
}

/** Every number of ascensions, 1 to MAX_ASCENSIONS. */
export const ALL_COUNTS = () => Array.from({ length: MAX_ASCENSIONS }, (_, i) => i + 1);

/** The player's dates alone, as a schedule (every weekly hour Available), or null when there are none. The
 *  weekly hours Chain Finder keeps to are the table's (lib/availability/SPLIT.md §3). */
export function datesOnly(schedule: AvailabilitySchedule | null): AvailabilitySchedule | null {
  if (!schedule || !Object.keys(schedule.dates).length) return null;
  return { timezone: schedule.timezone, weekly: Array.from({ length: WEEK_HOURS }, () => 'all' as const), dates: { ...schedule.dates } };
}

/** The player's dates that aren't fully Available, as spans from `from` (routeFinder.ts `FindOptions.dates`):
 *  no build may run into one. */
export function datesBlocked(dates: AvailabilitySchedule | null, from: number): Blocked {
  const d = datesOnly(dates);
  return d ? compileAvailability(d, from - 86400, HOURS_HORIZON_DAYS)!.belowAll : [];
}

/** The player's Unavailable dates (the ones that hold shifts too), in their zone, or undefined when none. */
export function unavailableDates(dates: AvailabilitySchedule | null): DateOverlay | undefined {
  const none = Object.entries(dates?.dates ?? {}).filter(([, l]) => l === 'none');
  return dates && none.length ? { timezone: dates.timezone, dates: Object.fromEntries(none) as Record<string, 'none'> } : undefined;
}

/** The spans no prestige may start in, for a plan starting at `from`: every time the table's week or the
 *  player's dates aren't 'Available' (a prestige starts a build, which needs it; lib/availability/PLAN.md §7.1),
 *  laid out for the years a route can take. */
export function blockedSpans(table: TableAvailability | undefined, dates: AvailabilitySchedule | null, from: number): Blocked {
  const parts: Blocked = [];
  if (table) parts.push(...compileAvailability(scheduleOfTable(table), from - 86400, HOURS_HORIZON_DAYS)!.belowAll);
  const d = datesOnly(dates);
  if (d) parts.push(...compileAvailability(d, from - 86400, HOURS_HORIZON_DAYS)!.belowAll);
  return mergeBlocked(parts);
}

export const useChainFinderStore = defineStore('chainFinder', () => {
  const initialState = useInitialStateStore();

  const mode = ref<ChainFinderTargetMode>('te');
  const targetTE = ref(MAX_TE);
  /** By a date's deadline, a unix second. The picker shows it in `timezone`; changing the zone keeps
   *  the moment and changes how it reads. */
  const deadline = ref(defaultDeadline());
  const timezone = ref(Intl.DateTimeFormat().resolvedOptions().timeZone);
  /**
   * A date input and a time input over one instant, both read in `timezone`: changing the zone keeps
   * the instant and changes how it reads. An emptied field is ignored.
   */
  function localInputs(instant: { value: number }) {
    const set = (d: string, t: string) => {
      const at = getLocalTimestampInTimezone(d, t, timezone.value);
      if (Number.isFinite(at)) instant.value = at;
    };
    const date = computed({
      get: () => formatUnixToDateInput(instant.value, timezone.value),
      set: v => set(v, time.value),
    });
    const time = computed({
      get: () => formatUnixToTimeInput(instant.value, timezone.value),
      set: v => set(date.value, v),
    });
    return { date, time };
  }
  const { date: deadlineDate, time: deadlineTime } = localInputs(deadline);

  /** 'now': the save as it is, right now. 'hypothetical': a prestige at a TE and moment of the user's
   *  choosing, ignoring the save. */
  const startMode = ref<StartMode>('now');
  /** The hypothetical start: a unix second (default: the next whole hour) and a TE (null: the save's). */
  const hypotheticalStart = ref(Math.ceil(Date.now() / 1000 / 3600) * 3600);
  const hypotheticalTE = ref<number | null>(null);
  const { date: hypotheticalDate, time: hypotheticalTime } = localInputs(hypotheticalStart);
  /** Which of the hypothetical date and TE are given. Both: a fresh prestige then, at that TE, ignoring
   *  the save. One: the save's ascension in progress continues until then, or to that TE, and prestiges
   *  (`forcedKind`). */
  const hypotheticalUseDate = ref(true);
  const hypotheticalUseTE = ref(true);
  /** Filter: the numbers of ascensions to show. The search stops at the highest of them, so any lower
   *  count shows without a new search. */
  const ascensionCounts = ref<number[]>(ALL_COUNTS());
  /** Filter: the player's dates, from the schedule shared with the other planners (its weekly hours aren't
   *  used here: the table's are). */
  const availability = useAvailabilityStore();
  const activeDates = computed(() => datesOnly(availability.active));
  const blockFilters = computed<BlockFilters>(() => ({ availability: activeDates.value ? JSON.stringify(activeDates.value) : '' }));
  /** Filter: let a prestige wait whole hours when the eggs laid meanwhile end the route sooner
   *  (routeFinder.ts `holdRoute`). */
  const waitForEggs = ref(true);
  const anyBlocks = (f: BlockFilters) => !!f.availability;
  /** The schedule differs from what the shown answer was found with. */
  const avoidChanged = computed(() => {
    const was = answer.value?.blocks;
    if (!was) return false;
    return (was.availability ?? '') !== blockFilters.value.availability;
  });
  /** Waiting for eggs was turned on or off since the shown answer. */
  const waitsChanged = computed(() => !!answer.value && answer.value.waitForEggs !== waitForEggs.value);
  /** A number of ascensions is picked that the shown answer's search stopped short of. */
  const countsPastAnswer = computed(
    () => !!answer.value && ascensionCounts.value.some(n => n > answer.value!.options.maxAscensions)
  );

  const header = shallowRef<TableHeader | null>(null);
  /** The loaded table's lowest one-day row (worker `oneDayRow`), on its own earnings artifacts. */
  const tableOneDayRow = ref<number | null>(null);
  /** The store's one-day TEs for every delivery set, fetched as the page loads; null until (or unless)
   *  it is there, and when the simulator or the colleggtibles changed since it was built (a stale
   *  answer is worse than the loaded table's own). */
  const oneDayFile = shallowRef<OneDayBuilds | null>(null);
  fetchOneDayBuilds().then(f => {
    const behind = f ? oneDayStale(f) : [];
    if (behind.length) console.info(`Chain Finder: one-day builds file is behind (${behind.join(', ')}); using the table's own`);
    oneDayFile.value = f && !behind.length ? f : null;
  });
  /** What's missing or unexpected in the loaded table's header (buildTable/header.ts). */
  const headerWarnings = computed(() =>
    header.value
      ? [
          ...tableHeaderWarnings(header.value as unknown as Record<string, unknown>),
        ]
      : []
  );
  /** Simulator changes the loaded table doesn't have, oldest first (simChanges.ts). */
  const simChanges = computed(() => (header.value ? simChangesSince(header.value) : []));
  /** Colleggtibles added or retuned since the loaded table (colleggtibleChanges.ts). */
  const colleggtibleChanges = computed(() => (header.value ? colleggtibleChangesSince(header.value) : []));
  const tableSource = ref('');
  /** The table in use is the store's pick (not a file or a cloud table). */
  const tableFromStore = ref(false);
  /** Why the table in use is not built for the player's own gear or delivery set; '' when it is. */
  const tableNote = ref('');
  const tableStatus = ref<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const status = ref<'idle' | 'running' | 'done' | 'error'>('idle');
  const progress = ref<{ done: number; of: number; stage?: 'waits' } | null>(null);
  const answer = shallowRef<InstantAnswer | null>(null);
  const error = ref('');
  /** Chain comparison for one of the answer's routes, and whether the answer is folded away for it. */
  const comparison = ref<Comparison | null>(null);
  const answerCollapsed = ref(false);

  /** A backup fetched from this tab (`refreshBackup`), newer than the loaded save's. Only the Chain
   *  Finder reads it: the rest of the page keeps the save it loaded. */
  const refreshedBackup = shallowRef<ei.IBackup | null>(null);
  /** The backup Chain Finder reads: the refreshed one, else the loaded save's, as it came. */
  const backup = computed(() => refreshedBackup.value ?? (initialState.hasData ? initialState.rawBackup : null));
  const refreshing = ref(false);

  /** The ascension in progress in `backup`, as of `detect()` (lib/chainFinder/currentAscension.ts). */
  const current = shallowRef<CurrentAscension | null>(null);
  /** Read the ascension in progress again, its catch-up worked out to now. */
  function detect(now = Math.floor(Date.now() / 1000)): void {
    try {
      current.value = backup.value ? readCurrentAscension(backup.value, now) : null;
    } catch (err) {
      console.error('Chain Finder: could not read the current ascension', err);
      current.value = null;
    }
  }

  /** Fetch the player's latest backup for this tab, and read the ascension in progress from it. */
  async function refreshBackup(): Promise<void> {
    const playerId = resolveFetchablePlayerId();
    if (!playerId || refreshing.value) return;
    refreshing.value = true;
    error.value = '';
    try {
      refreshedBackup.value = (await fetchPlayerBackup(playerId)).backup;
      detect();
    } catch (err) {
      error.value = `Couldn't fetch your latest backup: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      refreshing.value = false;
    }
  }
  /** Another save loaded on the page replaces anything fetched here. */
  function onSaveLoaded(): void {
    refreshedBackup.value = null;
    detect();
  }

  /** Bumped when the page switches to another account: a search or table load the last account
   *  started is dropped when it answers. */
  let account = 0;
  /**
   * Another account loaded (the player form, or a plan for another player): what was found for the
   * last one is cleared until a search runs again, and a table the store picked by their id and gear
   * is picked again. A fresh backup of the same account keeps the answer (`onSaveLoaded`).
   */
  function onAccountChanged(): void {
    account++;
    refreshedBackup.value = null;
    answer.value = null;
    comparison.value = null;
    answerCollapsed.value = false;
    status.value = 'idle';
    progress.value = null;
    error.value = '';
    // A hand-loaded table (pickedFor null) is the user's to keep.
    if (pickedFor !== null && tableStatus.value !== 'idle') {
      const was = account;
      void (loadingTable ?? Promise.resolve()).then(() => {
        if (was === account) return loadTable();
      });
    }
  }
  watch(
    () => initialState.playerId,
    (id, was) => {
      if (id !== was) onAccountChanged();
    }
  );

  /** The save's egg counts in table order (catch-up included when an ascension is in progress), or
   *  null with no save loaded. */
  const saveDelivered = computed<number[] | null>(() => {
    if (current.value) return current.value.delivered;
    if (!backup.value) return null;
    const { eggsDelivered } = parseVirtueProgress(backup.value);
    return EGG_ORDER.map(e => eggsDelivered[e] || 0);
  });
  /** The TE the save would prestige with: every threshold its eggs have passed (claimed + pending). */
  const saveTE = computed(() =>
    saveDelivered.value ? saveDelivered.value.reduce((n, d) => n + countTEThresholdsPassed(d), 0) : null
  );
  /** The save's artifacts and stones (lib/chainFinder/earningsShift.ts), or the maxed ones with no
   *  save: what Reset returns `loadout` to. */
  const defaultLoadout = computed<AutoLoadoutInputs>(() => {
    if (backup.value) {
      try {
        return chainFinderLoadoutFromBackup(backup.value);
      } catch (err) {
        console.error("Chain Finder: could not read the save's artifacts", err);
      }
    }
    return chainFinderLoadout(maxedLoadoutInputs());
  });
  /** The artifacts and stones searched with: the save's until edited, to try higher or lower ones.
   *  Another save replaces any edits. */
  const loadout = ref<AutoLoadoutInputs>(cloneLoadoutInputs(defaultLoadout.value));
  watch(defaultLoadout, d => (loadout.value = cloneLoadoutInputs(d)));
  /** Clothed TE `loadout`'s earnings artifacts are below the loaded table's (0 with no table). */
  const earningsShift = computed(() => (header.value ? earningsShiftOf(loadout.value, header.value) : 0));
  /** `loadout`'s delivery set is the loaded table's, which is what the search assumes either way. */
  const deliveryMatches = computed(() => !header.value || deliveryMatchesTable(loadout.value, header.value));
  /** The earnings artifacts were changed since the shown answer. */
  const artifactsChanged = computed(() => !!answer.value && answer.value.earningsShift !== earningsShift.value);
  /**
   * The player's one-day build TE for `loadout` (its delivery set and earnings artifacts): the store's
   * answer for that exact delivery set, its shortfall from the perfect earnings set added; else the
   * loaded table's own, read the same way it is searched. Null when neither has one.
   */
  const oneDay = computed<OneDayGoal | null>(() => {
    const file = oneDayFile.value;
    const set = file ? oneDaySetFor(file, loadoutDelivery.value) : null;
    if (file && set?.te != null) {
      const shift = earningsShiftOf(loadout.value, { cteBonus: file.cteBonus });
      return { te: oneDayTarget(set.te, shift, MAX_TE), base: set.te, shift, source: 'file' };
    }
    const row = tableOneDayRow.value;
    if (row === null || !header.value) return null;
    return { te: oneDayTarget(row, earningsShift.value, MAX_TE), base: row, shift: earningsShift.value, source: 'table' };
  });
  /** The loadout's best tachyon and quantum against the loaded table's (lib/chainFinder/deliveryStones.ts),
   *  or null when they match or no table is loaded. Only said, never corrected for. */
  const stoneComparison = computed(() =>
    header.value ? compareDeliveryStones(loadout.value.stones, header.value) : null
  );
  /** The store's table in use wasn't built on perfect stones, as every store table should be. */
  const storeStonesImperfect = computed(
    () => tableFromStore.value && !!header.value && storeTableImperfect(header.value)
  );
  /** The table row a start TE reads: lower by the earnings shift, rounded down (table.ts
   *  `shiftedLookup`). */
  const rowFor = (te: number) => Math.floor(te - earningsShift.value);

  /** Starting from the save right now (needs a save): then the ascension in progress can continue.
   *  Otherwise the start is hypothetical. */
  const fromSave = computed(() => startMode.value === 'now' && saveTE.value !== null);
  /** Hypothetical with only a TE or only a date, and a save to continue: the save's ascension in
   *  progress continues to that TE ('te') or until that moment ('date'), then prestiges. */
  const forcedKind = computed<'te' | 'date' | null>(() => {
    if (startMode.value !== 'hypothetical' || saveTE.value === null) return null;
    if (hypotheticalUseTE.value === hypotheticalUseDate.value) return null;
    return hypotheticalUseTE.value ? 'te' : 'date';
  });
  /** The routes start from the save as it is now: Right now, or a forced first prestige. */
  const usesSave = computed(() => fromSave.value || forcedKind.value !== null);
  /** A forced prestige at a date is on its whole hour, where the table's builds start. */
  const forcedAt = computed(() => nextHour(hypotheticalStart.value));
  const startTE = computed(() => (usesSave.value ? saveTE.value! : (hypotheticalTE.value ?? saveTE.value ?? 0)));
  /** When the plan starts: now, or the hypothetical moment. A forced date with no ascension in
   *  progress to continue starts there, from the save's counts. */
  const startAt = (now: number) => {
    if (!usesSave.value) return hypotheticalStart.value;
    return forcedKind.value === 'date' && !current.value ? forcedAt.value : now;
  };
  /** What the search fixes as the first prestige (`FindOptions.forced`), or undefined. */
  const forced = computed<ForcedFirst | undefined>(() => {
    if (!current.value) return undefined;
    if (forcedKind.value === 'te' && hypotheticalTE.value !== null) return { te: hypotheticalTE.value };
    if (forcedKind.value === 'date') return { at: forcedAt.value };
    return undefined;
  });

  let worker: Worker | null = null;
  let nextRequestId = 0;
  const pending = new Map<number, (r: ChainFinderResponse) => void>();

  function send(message: ChainFinderRequest, transfer: Transferable[] = []): void {
    if (!worker) {
      worker = new Worker(new URL('../workers/chainFinder.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<ChainFinderResponse>) =>
        pending.get(event.data.requestId)?.(event.data);
      worker.onerror = (event: ErrorEvent) => {
        for (const handler of pending.values())
          handler({ type: 'error', requestId: -1, message: event.message || 'Chain Finder worker failed' });
        pending.clear();
        worker?.terminate();
        worker = null;
      };
    }
    worker.postMessage(message, transfer);
  }

  /** Hand a table's bytes to the worker — on their own, or joined to the maxed table's above
   *  `high.split` (a gear table below, the maxed one from there, its delivery rate scaled); resolves
   *  with its header. */
  function loadBytes(
    bytes: ArrayBuffer,
    source: string,
    high?: { bytes: ArrayBuffer; split: number; scale: number }
  ): Promise<void> {
    const requestId = nextRequestId++;
    tableStatus.value = 'loading';
    error.value = '';
    return new Promise(resolve => {
      pending.set(requestId, r => {
        pending.delete(requestId);
        if (r.type === 'loaded') {
          header.value = r.header;
          tableFromStore.value = pickedFor !== null;
          tableOneDayRow.value = r.oneDayRow;
          tableSource.value = source;
          tableStatus.value = 'ready';
          // What the answer is priced with, in the console as well as under the table's name.
          const used = describeTableArtifacts(r.header);
          console.info(
            `Chain Finder: table "${source}" (${r.header.from}-${r.header.to}, simulator ${r.header.simVersion ?? 'unstamped'})` +
              (used ? `\n  built with ${used}` : '\n  its header records no artifact sets'),
            tableArtifacts(r.header)
          );
        } else if (r.type === 'error') {
          header.value = null;
          tableStatus.value = 'error';
          error.value = `Couldn't read the table (${source}): ${r.message}`;
        }
        resolve();
      });
      send({ kind: 'load', requestId, bytes, ...(high ? { high } : {}) }, [bytes, ...(high ? [high.bytes] : [])]);
    });
  }

  /** The context a gear stamp is computed in: the backup the Chain Finder reads (the refreshed one
   *  when there is one), with the epic research and colleggtibles parsed from it. */
  const gearContext = computed(() => backupGearContext(backup.value));

  /** Where the player's own table would be: a slow hash of their id (tableGear.ts `tableName`),
   *  worked out once per id; the id never leaves the page. */
  let ownName: { id: string; name: Promise<string> } | null = null;

  const labelOf = (id: string) => getArtifact(id)?.label ?? id;

  /** `loadout`'s delivery set, as the table is picked by it: the fixed one, or the one the inventory
   *  would wear. */
  const loadoutDelivery = computed(() => {
    const d = loadout.value.delivery;
    return d.mode === 'fixed' ? d.artifactIds : seedFixedDeliveryFromAuto(loadout.value);
  });
  /** `loadout` was edited away from the save: the save's own gear (account and gear tables) is then
   *  not what is searched with. */
  const loadoutEdited = computed(() => !loadoutInputsEqual(loadout.value, defaultLoadout.value));
  /** What `loadTable` picks a table by; a change picks again. */
  const tablePick = computed(
    () => `${loadoutEdited.value ? 'edited' : 'save'}|${deliveryCoreKey(loadoutDelivery.value)}`
  );
  /** The `tablePick` the store's table was picked for; null before one is, and for a file loaded by
   *  hand, which a change in `loadout` leaves alone. */
  let pickedFor: string | null = null;

  /**
   * Load the best table the store has for `loadout` (the Artifacts & stones section): while it is the
   * save's, their own account table when the store has one whose gear stamp still matches; else a gear
   * table built on gear exactly like theirs, below GEAR_TABLE_TO with the maxed table from there at
   * their delivery rate. Then, edited or not, a delivery table for its metronome, compass and gusset;
   * else the maxed table. The store's catalog (`/tables/index.json`) says which tables exist before
   * anything is downloaded; without it (offline, or a web page in its place) the maxed table's own URL
   * is all that is tried.
   */
  let loadingTable: Promise<void> | null = null;
  async function loadTable(): Promise<void> {
    if (loadingTable) return loadingTable;
    loadingTable = (async () => {
      tableStatus.value = 'loading';
      error.value = '';
      tableNote.value = '';
      pickedFor = tablePick.value;
      const deliveryIds = [...loadoutDelivery.value];
      try {
        const entries = await fetchCatalog();
        // The save's own gear only while the section is the save's.
        const ctx = loadoutEdited.value ? null : gearContext.value;
        const id = (backup.value as { eiUserId?: string } | null)?.eiUserId ?? resolveFetchablePlayerId();

        // The player's own table, when the store has one and its gear still matches their save.
        if (entries && ctx && id) {
          if (ownName?.id !== id) ownName = { id, name: tableName(id) };
          const entry = findTable(entries, `${await ownName.name}.gz`);
          if (entry) {
            const ownBytes = await fetchTableBytes(tableUrl(entry.name));
            const own = readTable(ownBytes);
            if (own.header.gear) {
              const stamp = gearStamp(ctx, getOptimalEarningsSet(ctx.rawBackup!), own.header.gear.research ?? {});
              const changes = stamp ? gearChanges(own.header.gear, stamp) : ['gear'];
              if (!changes.length) {
                await loadBytes(ownBytes, entry.name);
                return;
              }
              tableNote.value = `Your own table is out of date for your save (its ${changes.join(', ')} changed); using the best other table.`;
            }
          }
        }

        // The maxed table: the answer on its own, the half above every gear table, and the k3 the
        // other tables are matched against. Without one in the catalog the store has nothing to
        // compare a gear stamp or a delivery set with, so say so rather than fetch a name that is
        // not there.
        const maxedEntry = entries ? maxedTable(entries) : null;
        if (entries && !maxedEntry) {
          const counts = new Map<string, number>();
          for (const entry of entries) counts.set(entry.kind, (counts.get(entry.kind) ?? 0) + 1);
          throw new Error(
            `the table store lists ${entries.length} table${entries.length === 1 ? '' : 's'} ` +
              `(${[...counts].map(([kind, n]) => `${n} ${kind}`).join(', ')}) and no maxed table, ` +
              'so there is nothing to compare your gear with'
          );
        }
        const maxedName = maxedEntry?.name ?? 'table.bin';
        const maxedBytes = await fetchTableBytes(maxedEntry ? tableUrl(maxedEntry.name) : DEFAULT_TABLE_URL);
        const maxed = readTable(maxedBytes);

        // A gear table built on gear exactly like the player's, below GEAR_TABLE_TO; the maxed one
        // from there, its delivery rate scaled to the player's (deliveryScale.ts).
        if (entries && ctx && maxed.header.k3?.research) {
          const k3 = { research: maxed.header.k3.research, delivery: maxed.header.k3.delivery ?? [] };
          const stamp = gearStamp(ctx, getOptimalEarningsSet(ctx.rawBackup!), k3.research);
          if (stamp) {
            const scale = instantDeliveryScale(ctx, k3);
            for (const gearName of await gearTableNames(stamp)) {
              const entry = findTable(entries, `${gearName}.gz`);
              if (!entry) continue;
              try {
                const gearBytes = await fetchTableBytes(tableUrl(entry.name));
                await loadBytes(gearBytes, `${entry.name} + ${maxedName} from ${GEAR_TABLE_TO}`, {
                  bytes: maxedBytes,
                  split: GEAR_TABLE_TO,
                  scale,
                });
                return;
              } catch (err) {
                if (isTableStall(err)) throw err;
                // Not under this name: the next one.
              }
            }
          }
        }

        // The table built for the loadout's metronome, compass and gusset, or the closest one: two of
        // the three, the third nearest (what the search then assumes, and what `deliveryMatches`
        // reports). The maxed table is one of them (its set is in its header, not the catalog). Their
        // earnings set is the maxed one, which `earningsShift` reads the table down for.
        const match = entries
          ? findDeliveryTable(
              entries.map(e => (e === maxedEntry ? { ...e, delivery: maxed.header.delivery ?? null } : e)),
              deliveryIds
            )
          : null;
        const sendIt = 'build one with the Table Builder and send it to joobrainie to upload.';
        if (match && !match.exact) {
          const swaps = match.differs.map(d => `${labelOf(d.table)} instead of ${d.mine ? labelOf(d.mine) : 'none'}`);
          tableNote.value = `No table for your exact delivery set, so this is the closest (${swaps.join(', ')}). For an exact one, ${sendIt}`;
        } else if (entries && !match) {
          tableNote.value = `No table close to your delivery set, so this is the maxed one. For yours, ${sendIt}`;
        }
        if (match && match.entry.kind !== 'maxed') {
          try {
            await loadBytes(await fetchTableBytes(tableUrl(match.entry.name)), match.entry.name);
            return;
          } catch (err) {
            if (isTableStall(err)) throw err;
            // Listed but unreadable: the maxed table is still an answer.
            tableNote.value = '';
          }
        }

        await loadBytes(maxedBytes, maxedName);
      } catch (err) {
        tableStatus.value = 'error';
        error.value = `Couldn't download the table: ${err instanceof Error ? err.message : String(err)}`;
      } finally {
        loadingTable = null;
      }
      // The section changed while this one loaded: pick again.
      if (pickedFor !== null && pickedFor !== tablePick.value) await loadTable();
    })();
    return loadingTable;
  }

  // A store table follows the Artifacts & stones section, a moment after it stops changing; an answer
  // found on another table is dropped, as when a file is loaded.
  let pickTimer: ReturnType<typeof setTimeout> | undefined;
  watch(tablePick, () => {
    clearTimeout(pickTimer);
    pickTimer = setTimeout(async () => {
      if (pickedFor === null || pickedFor === tablePick.value || loadingTable) return;
      const was = tableSource.value;
      await loadTable();
      if (tableSource.value !== was && status.value !== 'running') {
        answer.value = null;
        status.value = 'idle';
      }
    }, 500);
  });

  async function loadFile(file: File): Promise<void> {
    await loadExternal(await file.arrayBuffer(), file.name);
  }

  /**
   * Load a table that isn't the store's pick (a file, the player's cloud table, a shared one): a change in
   * `loadout` then leaves it alone. `bytes` is handed to the worker, so pass a copy if it's needed after.
   */
  async function loadExternal(bytes: ArrayBuffer, source: string): Promise<void> {
    pickedFor = null;
    tableNote.value = '';
    await loadBytes(bytes, source);
    answer.value = null;
    status.value = 'idle';
  }

  /** What's wrong with the inputs for the loaded table, or '' when a search can run. */
  const problem = computed(() => {
    const h = header.value;
    const te = startTE.value;
    if (!h) return '';
    if (!ascensionCounts.value.length) return 'Pick at least one number of ascensions in Filters.';
    const forcedProblem = forcedStartProblem(h);
    if (forcedProblem) return forcedProblem;
    // Continuing needs no table row at the start TE; a prestige does.
    const canContinue = usesSave.value && !!current.value;
    const row = rowFor(te);
    if (!Number.isInteger(te) || (!canContinue && (row < h.from || row > h.to)))
      return row === te
        ? `The table covers start TEs ${h.from}–${h.to}; you start at ${te}. Extend it to cover that in the Table Builder.`
        : `The table covers start TEs ${h.from}–${h.to}. You start at ${te}, but tables are built on maxed earnings ` +
            `artifacts and yours earn ${earningsShift.value.toFixed(2)} TE less, so Chain Finder reads your ${te} as ` +
            `row ${row}. ` +
            (row < TABLE_BUILDER_MIN_TE
              ? `Tables start no lower than ${TABLE_BUILDER_MIN_TE}, so a fresh prestige can't be searched from here ` +
                `with these artifacts${current.value ? ': start Right now to continue your current ascension instead' : ''}.`
              : `In the Table Builder, set the lowest start TE to ${row} or below and extend this table.`);
    if (mode.value === 'te' && !(Number.isInteger(targetTE.value) && targetTE.value > te && targetTE.value <= MAX_TE))
      return `Pick a target TE above ${te}, up to ${MAX_TE}.`;
    if (mode.value === 'date' && !(deadline.value > startAt(Date.now() / 1000)))
      return usesSave.value ? 'Pick a date in the future.' : 'Pick a date after the hypothetical start.';
    if (mode.value === 'date' && forcedKind.value === 'date' && !(deadline.value > forcedAt.value))
      return 'Pick a target date after your prestige.';
    return '';
  });

  /** What's wrong with Hypothetical's date and TE choice (`hypotheticalUseDate`/`UseTE`), or ''. */
  function forcedStartProblem(h: TableHeader): string {
    // Hypothetical is also what shows with no save, whatever `startMode` says.
    if (fromSave.value) return '';
    if (!hypotheticalUseDate.value && !hypotheticalUseTE.value) return 'Pick a prestige date, a TE, or both.';
    if (saveTE.value === null)
      return hypotheticalUseDate.value && hypotheticalUseTE.value
        ? ''
        : 'Without a save there is no ascension to continue: give both a date and a TE.';
    const now = Date.now() / 1000;
    if (forcedKind.value === 'date' && !(forcedAt.value > now)) return 'Pick a prestige date in the future.';
    if (forcedKind.value !== 'te') return '';
    const at = hypotheticalTE.value;
    if (at === null || !Number.isInteger(at) || at <= saveTE.value)
      return `Pick a TE above your current ${saveTE.value} to prestige at.`;
    if (!current.value) return `Your save has no ascension in progress to continue to ${at} TE.`;
    if (mode.value === 'te' && Number.isInteger(targetTE.value) && targetTE.value < at)
      return `Pick a target TE at or above ${at}, the TE you prestige at.`;
    // The prestige there needs the table's row, unless the route ends there.
    const row = rowFor(at);
    if ((mode.value === 'date' || at < targetTE.value) && (row < h.from || row > h.to))
      return (
        `The table covers start TEs ${h.from}–${h.to}, so it can't plan a prestige at ${at} TE` +
        (row === at ? '.' : ` (read as row ${row} with your earnings artifacts).`) +
        ' Extend it in the Table Builder.'
      );
    return '';
  }

  /**
   * What a table built over part of the start TEs (the Table Builder's lowest and highest) leaves out of
   * this search, one sentence each: it still runs. No ascension can start above the table's top row, so
   * a target above it is reached by one long last ascension from there or below. Stops above
   * `usefulStopMax` are never taken anyway, so a top at or past it loses nothing.
   */
  const rangeWarnings = computed<string[]>(() => {
    const h = header.value;
    if (!h || problem.value) return [];
    const shift = earningsShift.value;
    // The highest TE of the player's whose row is in the table (rowFor(te) <= h.to).
    const top = Math.floor(h.to + shift);
    const target = mode.value === 'date' ? MAX_TE : targetTE.value;
    const useful = USEFUL_STOP_MAX + Math.ceil(shift);
    const warnings: string[] = [];
    const lastStop = Math.min(useful, target - 1);
    const extend = "Raise the table's highest start TE in the Table Builder to search them.";
    if (startTE.value > top && target > startTE.value)
      warnings.push(
        `This table's start TEs stop at ${top} and you're at ${startTE.value}, so routes can only continue your ` +
          `current ascension to ${target} TE: any route that ascends again on the way isn't searched. ${extend}`
      );
    else if (target > top + 1 && top < lastStop)
      warnings.push(
        `This table's start TEs stop at ${top}, so no ascension in these routes starts above ${top}: the last one ` +
          `runs from ${top} or below all the way to ${target} TE. Routes that ascend again between ${top + 1} and ` +
          `${lastStop} aren't searched and could be faster. ${extend}`
      );
    return warnings;
  });

  /** Simulating the rest of a part-done build in the ascension in progress, before a search. */
  const simulatingBuild = ref(false);
  let buildWorker: Worker | null = null;
  let nextBuildRequestId = 0;

  /** The builds continuing `input`'s part-done build can take (lib/chainFinder/continueBuilds.ts),
   *  simulated in their own worker. */
  function simulateBuilds(input: ContinueBuildInput): Promise<BuildParams[]> {
    if (!buildWorker)
      buildWorker = new Worker(new URL('../workers/continueBuild.worker.ts', import.meta.url), { type: 'module' });
    const worker = buildWorker;
    const requestId = nextBuildRequestId++;
    return new Promise((resolve, reject) => {
      const done = () => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
      };
      const onMessage = (event: MessageEvent<ContinueBuildResponse>) => {
        if (event.data.requestId !== requestId) return;
        done();
        if (event.data.type === 'builds') resolve(event.data.builds);
        else reject(new Error(event.data.message));
      };
      const onError = (event: ErrorEvent) => {
        done();
        buildWorker?.terminate();
        buildWorker = null;
        reject(new Error(event.message || 'Chain Finder build worker failed'));
      };
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      // Plain data only: the stores' reactive proxies can't be cloned.
      worker.postMessage({ requestId, input: JSON.parse(JSON.stringify(input)) } satisfies ContinueBuildRequest);
    });
  }

  async function search(): Promise<void> {
    if (status.value === 'running') return;
    const asOf = account;
    if (tableStatus.value !== 'ready') await loadTable();
    if (asOf !== account || tableStatus.value !== 'ready' || problem.value) return;
    const now = Math.floor(Date.now() / 1000);
    // The catch-up runs to the moment the search starts from.
    if (usesSave.value) detect(now);
    const te = startTE.value;
    const cont = usesSave.value ? (current.value?.build ?? null) : null;
    const forcedFirst = cont ? forced.value : undefined;
    // A part-done build continues as the rest of that build, simulated from the same moment.
    let contBuilds: BuildParams[] | null = null;
    const continueBuild = cont ? current.value?.continueBuild : null;
    if (continueBuild) {
      status.value = 'running';
      simulatingBuild.value = true;
      error.value = '';
      try {
        contBuilds = await simulateBuilds(continueBuild);
      } catch (err) {
        if (asOf !== account) return;
        status.value = 'error';
        error.value = `Could not simulate the rest of your current build: ${err instanceof Error ? err.message : err}`;
        return;
      } finally {
        simulatingBuild.value = false;
      }
      // Another account loaded while the build was simulated: its search is not this one.
      if (asOf !== account) return;
    }
    // The save's real counts only when starting from the save's own TE; a typed start TE uses the
    // table's canonical share.
    const delivered = usesSave.value ? saveDelivered.value : null;
    const asked: Omit<InstantAnswer, 'found' | 'ms' | 'options'> = {
      ...(header.value?.availability ? { tableWeek: header.value.availability } : {}),
      mode: mode.value,
      startTE: te,
      start: startAt(now),
      final: mode.value === 'date' ? MAX_TE : targetTE.value,
      ...(mode.value === 'date' ? { deadline: deadline.value } : {}),
      timezone: timezone.value,
      hypothetical: !usesSave.value,
      ...(forcedFirst ? { forced: forcedFirst } : {}),
      ...(forcedKind.value === 'date' && !cont ? { laterPrestige: true } : {}),
      inProgress:
        cont && current.value ? { claimedTE: current.value.claimedTE, buildStep: current.value.buildStep } : null,
      blocks: blockFilters.value,
      waitForEggs: waitForEggs.value,
      startDelivered: [...(delivered ?? canonicalDelivered(te))],
      siloMode: !!header.value?.deferForEarnings,
      earningsShift: earningsShift.value,
    };
    const dates = anyBlocks(asked.blocks) ? activeDates.value : null;
    const avoid = blockedSpans(header.value?.availability, dates, asked.start);
    const dateSpans = datesBlocked(dates, asked.start);
    const tableSchedule = compileTableAvailability(header.value?.availability, asked.start, unavailableDates(dates));
    const options: InstantAnswer['options'] = {
      startTE: asked.startTE,
      start: asked.start,
      final: asked.final,
      maxAscensions: Math.max(...ascensionCounts.value),
      minLegSeconds: MIN_LEG_SECONDS,
      ...(asked.deadline !== undefined ? { deadline: asked.deadline } : {}),
      ...(delivered ? { startDelivered: [...delivered] } : {}),
      ...(cont ? { cont: { ...cont, delivered: [...cont.delivered] } } : {}),
      ...(forcedFirst ? { forced: { ...forcedFirst } } : {}),
      ...(contBuilds?.length ? { contBuilds } : {}),
      ...(avoid.length ? { avoid } : {}),
      ...(dateSpans.length ? { dates: dateSpans } : {}),
      ...(cont && current.value ? { contEgg: EGG_ORDER.indexOf(current.value.egg) } : {}),
      ...(asked.waitForEggs ? { waitForEggs: true } : {}),
      ...(asked.earningsShift > 0 ? { earningsShift: asked.earningsShift } : {}),
      // A table built for a schedule times its TE-phase shifts by it (the table's own week, not the player's),
      // and the player's Unavailable dates hold them too (lib/availability/SPLIT.md §7).
      ...(tableSchedule ? { tableSchedule } : {}),
    };
    const requestId = nextRequestId++;
    status.value = 'running';
    progress.value = null;
    error.value = '';
    await new Promise<void>(resolve => {
      pending.set(requestId, r => {
        if (r.type === 'progress') {
          progress.value = { done: r.done, of: r.of, ...(r.stage === 'waits' ? { stage: r.stage } : {}) };
          return;
        }
        pending.delete(requestId);
        if (asOf !== account) {
          // Found for the account loaded before: `onAccountChanged` already cleared what it showed.
        } else if (r.type === 'result') {
          answer.value = { ...asked, options, found: r.found, ms: r.ms };
          comparison.value = null;
          answerCollapsed.value = false;
          status.value = 'done';
        } else if (r.type === 'error') {
          status.value = 'error';
          error.value = r.message;
        }
        resolve();
      });
      send({ kind: 'search', requestId, options });
    });
  }

  /** Open Chain comparison on one of the answer's routes, folding the answer away. Its filters start
   *  from the route: its smallest and largest TE between prestiges. */
  function exploreSimilar(route: Route): void {
    const a = answer.value;
    if (!a || status.value === 'running') return;
    const gaps = chainGaps(route.chain, a.startTE);
    // Routes and the worker's answers are never changed in place: kept raw, they post to the worker
    // as they are (a reactive proxy can't be cloned) and aren't made deeply reactive for nothing.
    comparison.value = {
      route: markRaw(route),
      filter: {
        slackDays: DEFAULT_SLACK_DAYS,
        minGap: gaps.length ? Math.min(...gaps) : 1,
        maxGap: gaps.length ? Math.max(...gaps) : MAX_TE,
        windows: [],
      },
      status: 'finding',
      progress: null,
      space: null,
      matches: null,
      routes: null,
      waited: null,
      waits: 'none',
      perWait: 0,
      error: '',
    };
    answerCollapsed.value = true;
    findSpace();
  }

  /** The comparison open now, if it is still `c`. */
  const still = (c: Comparison) => (comparison.value === c ? c : null);

  let spaceRequest = -1;
  /** Every chain the filters let through, found again (the worker keeps them for filtering). Only the
   *  newest search counts: an older one still running is dropped when it answers. */
  function findSpace(): void {
    const a = answer.value;
    const c = comparison.value;
    if (!a || !c) return;
    const requestId = (spaceRequest = nextRequestId++);
    Object.assign(c, { status: 'finding', progress: null, matches: null, routes: null, waited: null, waits: 'none' });
    pending.set(requestId, r => {
      const live = spaceRequest === requestId ? still(c) : null;
      if (r.type === 'progress') {
        if (live && r.stage && r.stage !== 'waits') live.progress = { stage: r.stage, done: r.done, of: r.of };
        return;
      }
      pending.delete(requestId);
      if (!live) return;
      live.progress = null;
      if (r.type === 'space') {
        live.space = markRaw(r.summary);
        live.status = 'ready';
        filterSpace();
      } else if (r.type === 'error') Object.assign(live, { status: 'error', error: r.message });
    });
    send({ kind: 'space', requestId, options: a.options, route: c.route, filter: spaceFilter(c, a.timezone) });
  }

  let filterRequest = -1;
  /** The filters as the worker reads them: the latest end from your plan's, windows as unix spans in
   *  the answer's zone. */
  function spaceFilter(c: Comparison, timezone: string): SpaceFilter {
    const f = c.filter;
    const windows = f.windows.flatMap(w => {
      const day = getLocalTimestampInTimezone(w.date, '00:00', timezone);
      const days = Math.max(0, Number(w.days) || 0);
      return Number.isFinite(day) ? [[day - days * 86400, day + (days + 1) * 86400] as [number, number]] : [];
    });
    return {
      limit: c.route.end + Math.max(0, Number(f.slackDays) || 0) * 86400,
      minGap: Number.isFinite(f.minGap) ? f.minGap : 0,
      maxGap: Number.isFinite(f.maxGap) ? f.maxGap : MAX_TE,
      windows,
    };
  }

  /** Apply the filters: in the worker's chains, or, when they let through anything the search left out
   *  (more days slower, wider TE gaps, a window fewer), or it stopped early and they now ask for less,
   *  after finding the chains again. */
  function filterSpace(): void {
    const a = answer.value;
    const c = comparison.value;
    if (!a || !c?.space || c.status === 'finding') return;
    const f = spaceFilter(c, a.timezone);
    const was = c.space.searched;
    const span = (w: [number, number]) => w.join('-');
    const wider =
      f.limit > was.limit ||
      f.minGap < was.minGap ||
      f.maxGap > was.maxGap ||
      was.windows.some(w => !f.windows.map(span).includes(span(w)));
    if (wider || (c.space.capped && JSON.stringify(f) !== JSON.stringify(was))) return findSpace();
    pending.delete(filterRequest);
    const requestId = (filterRequest = nextRequestId++);
    pending.set(requestId, r => {
      const live = still(c);
      if (!live || filterRequest !== requestId) return pending.delete(requestId);
      if (r.type === 'progress') {
        if (r.stage === 'waits') live.progress = { stage: 'waits', done: r.done, of: r.of };
        return;
      }
      if (r.type === 'filtered') {
        Object.assign(live, {
          matches: r.matches,
          routes: r.routes && markRaw(r.routes),
          waited: null,
          waits: r.waits ? 'running' : 'none',
          perWait: r.perWait,
          progress: null,
        });
        if (!r.waits) pending.delete(requestId);
        return;
      }
      pending.delete(requestId);
      live.progress = null;
      if (r.type === 'waited') Object.assign(live, { waited: markRaw(r.routes), waits: 'done' });
      else if (r.type === 'error') Object.assign(live, { status: 'error', error: r.message });
    });
    send({ kind: 'filter', requestId, filter: f, show: SHOW_LIMIT });
  }

  // Filtering again a moment after the filters stop changing.
  let filterTimer: ReturnType<typeof setTimeout> | undefined;
  watch(
    () => comparison.value && JSON.stringify(comparison.value.filter),
    (now, was) => {
      if (!now || !was) return;
      clearTimeout(filterTimer);
      filterTimer = setTimeout(filterSpace, 300);
    }
  );

  function closeComparison(): void {
    comparison.value = null;
    answerCollapsed.value = false;
  }

  return {
    mode,
    targetTE,
    deadlineDate,
    deadlineTime,
    timezone,
    startMode,
    hypotheticalStart,
    hypotheticalTE,
    hypotheticalDate,
    hypotheticalTime,
    hypotheticalUseDate,
    hypotheticalUseTE,
    forcedKind,
    forcedAt,
    usesSave,
    ascensionCounts,
    avoidChanged,
    waitForEggs,
    waitsChanged,
    countsPastAnswer,
    header,
    headerWarnings,
    simChanges,
    colleggtibleChanges,
    tableSource,
    tableNote,
    tableStatus,
    status,
    progress,
    simulatingBuild,
    answer,
    error,
    comparison,
    answerCollapsed,
    exploreSimilar,
    closeComparison,
    current,
    detect,
    backup,
    refreshing,
    refreshBackup,
    onSaveLoaded,
    fromSave,
    saveTE,
    startTE,
    earningsShift,
    oneDay,
    loadout,
    defaultLoadout,
    deliveryMatches,
    artifactsChanged,
    stoneComparison,
    storeStonesImperfect,
    tableFromStore,
    deadline,
    problem,
    rangeWarnings,
    loadTable,
    loadFile,
    loadExternal,
    search,
  };
});
