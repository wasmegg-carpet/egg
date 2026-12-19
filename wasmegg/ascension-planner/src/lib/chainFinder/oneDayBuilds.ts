/**
 * One-day builds: an ascension whose whole build (every research and vehicle) is bought inside the one
 * Research Sale it starts in, so it runs at its delivery set's full rate from the next day on
 * (routeFinder.ts `isOneDayBuild`). Prestiged as the sale starts (Friday 9:00 Pacific), on perfect
 * earnings artifacts, a maxed account makes one from about 320 TE.
 *
 * WHERE THE TE COMES FROM. scripts/oneDayBuilds.ts simulates the lowest such TE for every delivery
 * set the Table Builder offers and packs the answers into the header of a one-row placeholder table
 * (buildTable/oneDayPack.ts), ONE_DAY_FILE, since the table store takes only table files. It sits
 * next to the tables, so the Chain Finder has it on load. Like a table, it goes stale when the
 * simulator or the colleggtibles change (`oneDayStale`); it is then left unused until rebuilt. A player's own target is that TE plus the Clothed TE
 * their earnings artifacts are short of the perfect set's (the shift the tables are read lower by).
 * For a delivery set the file doesn't have (or before it is uploaded), the loaded table's own
 * Friday 9:00 column says the same thing (`oneDayRow`).
 */
import type { BuildParams } from './precomputedLeg';
import { isOneDayBuild } from './routeFinder';
import { readTable } from './table';
import { deliveryCoreKey, tableUrl } from './tableCatalog';
import { fetchTableBytes } from './tableFetch';
import { colleggtibleChanges, type TableColleggtibles } from './colleggtibleChanges';
import { simChangesSince } from './simChanges';

/** The start TEs scripts/oneDayBuilds.ts searches between (the Table Builder's range). */
export const ONE_DAY_FROM = 50;
export const ONE_DAY_TO = 489;

/** Friday 9:00 Pacific as an hour of the table's week (0 = Monday 00:00): the sale's first hour. */
export const SALE_START_HOUR = 4 * 24 + 9;

/** The file's name in the table store (a `table-<name>-te<from>-<to>` name, one the store serves). */
export const ONE_DAY_FILE = 'table-one-day-builds-te0-0.bin.gz';

/** One delivery set's answer. */
export interface OneDayBuildSet {
  /** The delivery set as the Table Builder builds it: metronome, compass, gusset, lunar totem. */
  delivery: string[];
  /** buildTable/header.ts `deliveryKey`, as the store names its delivery tables. */
  deliveryKey: string;
  /** The set's full delivery rate, eggs per second (the table builder's k3 peak). */
  peak: number;
  /** The lowest start TE that makes a one-day build on perfect earnings artifacts; null when none up
   *  to ONE_DAY_TO does. */
  te: number | null;
  /** A TE just above `te` failed: the answer is the lowest, not a clean threshold. */
  notMonotone?: boolean;
}

export interface OneDayBuilds {
  version: 1;
  builtAt: string;
  simVersion: string;
  simChange?: string;
  /** SALE_START_HOUR, recorded. */
  startHour: number;
  /** The earnings set every answer assumes (the maxed one) and its Clothed TE. */
  earnings: string[];
  cteBonus: number;
  doubleEarnings: boolean;
  /** Each colleggtible's top-tier multiplier the answers assume (colleggtibleChanges.ts). */
  colleggtibles: TableColleggtibles;
  sets: OneDayBuildSet[];
}

/** The answers in a packed file's header (buildTable/oneDayPack.ts), or null when it holds none. */
export function readOneDayBuilds(bytes: ArrayBuffer): OneDayBuilds | null {
  const file = (readTable(bytes).header as { oneDayBuilds?: OneDayBuilds }).oneDayBuilds;
  return file?.version === 1 && Array.isArray(file.sets) && typeof file.cteBonus === 'number' ? file : null;
}

/** What the file is behind this page by: simulator changes since it was built, and colleggtibles
 *  added or retuned (a new customegg changes earnings, so the TEs, without any simulator change). */
export function oneDayStale(file: OneDayBuilds): string[] {
  return [
    ...simChangesSince({ simChange: file.simChange, simVersion: file.simVersion, builtAt: file.builtAt }).map(c => c.commit),
    ...colleggtibleChanges({ colleggtibles: file.colleggtibles }).map(c => c.id),
  ];
}

/** The store's file, or null when it doesn't have one (yet) or it can't be read. */
export async function fetchOneDayBuilds(): Promise<OneDayBuilds | null> {
  try {
    return readOneDayBuilds(await fetchTableBytes(tableUrl(ONE_DAY_FILE)));
  } catch {
    return null;
  }
}

/** The file's answer for a delivery set: matched by metronome, compass and gusset, as tables are
 *  (tableCatalog.ts `deliveryCoreKey`). */
export function oneDaySetFor(file: OneDayBuilds, deliveryIds: (string | null)[]): OneDayBuildSet | null {
  const key = deliveryCoreKey(deliveryIds);
  if (!key) return null;
  return file.sets.find(s => deliveryCoreKey(s.delivery) === key) ?? null;
}

/**
 * The lowest row of a table whose Friday 9:00 cell holds a one-day build, the row above it too (so
 * a lone row is not taken for the threshold); null when none does. Read unshifted: the row is a TE on
 * the table's own earnings artifacts.
 */
export function oneDayRow(
  lookup: (te: number, hour: number) => BuildParams[] | null,
  from: number,
  to: number,
  peak: number | undefined
): number | null {
  if (!peak) return null;
  const ok = (te: number) => (lookup(te, SALE_START_HOUR) ?? []).some(b => isOneDayBuild(b, peak));
  for (let te = from; te <= to; te++) if (ok(te) && (te === to || ok(te + 1))) return te;
  return null;
}

/** A player's one-day target: the TE on perfect artifacts, plus the Clothed TE theirs are short of
 *  those, rounded up (a table row is read at the TE less the shift, rounded down). */
export function oneDayTarget(te: number, shift: number, max = 490): number {
  return Math.min(max, Math.ceil(te + Math.max(0, shift) - 1e-9));
}
