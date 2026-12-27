/**
 * A table built for a player's availability schedule (lib/availability/PLAN.md §7.2-§7.3).
 *
 * A table has one cell per (start TE, Pacific hour of the reference week), so it can only hold a weekly
 * schedule. The player paints hours in their own zone; here that week is read once, at the reference
 * week, into 168 Pacific-hour levels (`TableAvailability.weekly`), and the cells are simulated against
 * that Pacific week. The header carries it, so a table says exactly what it assumed and Chain Finder
 * can lay out the same schedule. Zones that don't share US daylight saving drift up to an hour for part
 * of the year: accepted (PLAN.md §9). Dates are left out: Chain Finder applies them at search time.
 *
 * Node-free; shared by scripts/buildTable.ts and the Table Builder.
 */
import {
  compileAvailability,
  isUnrestricted,
  levelAt,
  openSchedule,
  type AvailabilitySchedule,
  type CompiledAvailability,
  type DateOverlay,
  type Level,
} from '@/lib/availability/schedule';
import { WEEK_HOURS, localTime, nextDate, weekdayOf } from '@/lib/availability/localTime';
import type { SimulationContext } from '@/auto/types';
import { REFERENCE_WEEK } from './cell';

export const PACIFIC = 'America/Los_Angeles';

/** The header's `availability`: absent on tables built for a player who is always available. */
export interface TableAvailability {
  /** 168 characters, one per Pacific hour of the week from Monday 00:00: '0' unavailable,
   *  '1' shifts only, '2' available. */
  weekly: string;
  /** The zone the player painted the hours in (for display; `weekly` is already Pacific). */
  timezone: string;
}

const CODE: Record<Level, string> = { none: '0', shift: '1', all: '2' };
const LEVEL: Record<string, Level> = { '0': 'none', '1': 'shift', '2': 'all' };

/** A player's schedule as a table holds it, or undefined when its weekly hours restrict nothing. */
export function tableAvailabilityOf(schedule: AvailabilitySchedule | null | undefined): TableAvailability | undefined {
  if (!schedule) return undefined;
  const weekOnly: AvailabilitySchedule = { ...schedule, dates: {} };
  if (isUnrestricted(weekOnly)) return undefined;
  const c = compileAvailability(weekOnly, REFERENCE_WEEK - 86400, 10)!;
  let weekly = '';
  // Each Pacific hour of the reference week (January: no clock change), read at its middle.
  for (let h = 0; h < WEEK_HOURS; h++) weekly += CODE[levelAt(c, REFERENCE_WEEK + h * 3600 + 1800)];
  return { weekly, timezone: schedule.timezone };
}

/** The Pacific schedule a table's cells were simulated with. */
export function scheduleOfTable(t: TableAvailability): AvailabilitySchedule {
  const s = openSchedule(PACIFIC);
  for (let h = 0; h < WEEK_HOURS; h++) s.weekly[h] = LEVEL[t.weekly[h]] ?? 'all';
  return s;
}

/**
 * A table's week read back in `tz`: 168 levels from local Monday 00:00, each hour read at its middle during the
 * reference week (January: no clock change in most zones). The inverse of `tableAvailabilityOf` for the zone the
 * week was painted in; another zone sees the same moments on its own clock.
 */
export function weekOfTable(t: TableAvailability, tz: string): Level[] {
  const c = compileTableAvailability(t, REFERENCE_WEEK - 2 * 86400)!;
  const weekly: Level[] = Array.from({ length: WEEK_HOURS }, () => 'all');
  // The reference week's local dates (Monday 2027-01-11 to Sunday 2027-01-17).
  let date = '2027-01-11';
  for (let d = 0; d < 7; d++, date = nextDate(date)) {
    for (let h = 0; h < 24; h++) weekly[weekdayOf(date) * 24 + h] = levelAt(c, localTime(date, `${String(h).padStart(2, '0')}:30`, tz));
  }
  return weekly;
}

/** A table's week as a schedule in `tz` (no dates), for showing it or handing it to the Auto planner. */
export function scheduleOfTableIn(t: TableAvailability | undefined, tz: string): AvailabilitySchedule {
  const s = openSchedule(tz);
  if (t) s.weekly = weekOfTable(t, tz);
  return s;
}

/** Whether a header's `availability` is well-formed. */
export function isTableAvailability(v: unknown): v is TableAvailability {
  const t = v as TableAvailability;
  return !!t && typeof t.weekly === 'string' && t.weekly.length === WEEK_HOURS && /^[012]+$/.test(t.weekly) && typeof t.timezone === 'string';
}

/** The table's schedule laid out from just before `from` (it extends itself on demand), with the player's
 *  `dates` (in their own zone) on top when given: Chain Finder's tails hold shifts for both (SPLIT.md §7). */
export function compileTableAvailability(
  t: TableAvailability | undefined,
  from = REFERENCE_WEEK,
  dates?: DateOverlay
): CompiledAvailability | undefined {
  return compileAvailability(t ? scheduleOfTable(t) : null, from - 86400, undefined, dates);
}

/** `context` simulating with the table's schedule (unchanged without one). */
export function withTableAvailability(context: SimulationContext, t: TableAvailability | undefined): SimulationContext {
  const availability = compileTableAvailability(t);
  return availability ? { ...context, availability } : context;
}

/** 8 hex digits (FNV-1a) naming a table's schedule in file names, like `deliveryKey`. '' when none. */
export function availabilityKey(t: TableAvailability | undefined): string {
  if (!t) return '';
  let h = 0x811c9dc5;
  for (let i = 0; i < t.weekly.length; i++) h = Math.imul(h ^ t.weekly.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/** Whether Pacific hours [h, h + hours) of the week are all available (wrapping past Sunday). */
export function allAvailable(t: TableAvailability | undefined, h: number, hours: number): boolean {
  if (!t) return true;
  for (let i = 0; i < hours; i++) if (t.weekly[(((h + i) % WEEK_HOURS) + WEEK_HOURS) % WEEK_HOURS] !== '2') return false;
  return true;
}
