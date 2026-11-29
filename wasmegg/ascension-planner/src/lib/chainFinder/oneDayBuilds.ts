/**
 * One-day builds: an ascension whose whole build (every research and vehicle) is bought inside the one
 * Research Sale it starts in, so it runs at its delivery set's full rate from the next day on
 * (routeFinder.ts `isOneDayBuild`). Prestiged as the sale starts (Friday 9:00 Pacific), on perfect
 * earnings artifacts, a maxed account makes one from about 320 TE.
 *
 * WHERE THE TE COMES FROM. scripts/oneDayBuilds.ts simulates the lowest such TE for every delivery
 * set the Table Builder offers and writes `one-day-builds.json`, kept in the table store next to the
 * tables so the Chain Finder has it on load. A player's own target is that TE plus the Clothed TE
 * their earnings artifacts are short of the perfect set's (the shift the tables are read lower by).
 * For a delivery set the file doesn't have (or before it is uploaded), the loaded table's own
 * Friday 9:00 column says the same thing (`oneDayRow`).
 */
import type { BuildParams } from './precomputedLeg';
import { isOneDayBuild } from './routeFinder';
import { deliveryCoreKey, TABLE_STORE } from './tableCatalog';

/** The start TEs scripts/oneDayBuilds.ts searches between (the Table Builder's range). */
export const ONE_DAY_FROM = 50;
export const ONE_DAY_TO = 489;

/** Friday 9:00 Pacific as an hour of the table's week (0 = Monday 00:00): the sale's first hour. */
export const SALE_START_HOUR = 4 * 24 + 9;

/** Where the file is served. */
export const ONE_DAY_URL = `${TABLE_STORE}/tables/one-day-builds.json`;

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
  sets: OneDayBuildSet[];
}

/** The file, or null when the store doesn't have it (yet) or it can't be read. Revalidated: it is
 *  replaced when the simulator changes. */
export async function fetchOneDayBuilds(
  fetchFn: (url: string, init?: RequestInit) => Promise<Response> = (u, i) => fetch(u, i)
): Promise<OneDayBuilds | null> {
  try {
    const res = await fetchFn(ONE_DAY_URL, { cache: 'no-cache' });
    if (!res.ok || /text\/html/.test(res.headers.get('content-type') ?? '')) return null;
    const file = (await res.json()) as OneDayBuilds;
    return file?.version === 1 && Array.isArray(file.sets) && typeof file.cteBonus === 'number' ? file : null;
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
