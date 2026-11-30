/**
 * The player's availability: for each hour of the week, and for whole dates, which actions they are
 * willing to take. See PLAN.md in this directory.
 *
 * Pure and plain-JSON (no Vue, no Pinia) so a schedule can ride in `SimulationContext` and through
 * `postMessage` to the planners' workers. A schedule is compiled once into span lists
 * (`CompiledAvailability`) the simulator queries by halving.
 */
import { WEEK_HOURS, daySpans, localDateOf, weeklySpans } from './localTime';
import {
  advanceFree,
  freeSecondsBetween,
  lastFreeBefore,
  mergeBlocked,
  nextAllowed as nextFree,
  spanAt,
  type Blocked,
} from './spans';

/** What the player is willing to do. Ordered: none < shift < all. */
export type Level = 'none' | 'shift' | 'all';

export const LEVELS: readonly Level[] = ['none', 'shift', 'all'];

const RANK: Record<Level, number> = { none: 0, shift: 1, all: 2 };

/** The stricter of two levels. */
export function stricter(a: Level, b: Level): Level {
  return RANK[a] <= RANK[b] ? a : b;
}

/** Whether `have` permits what `need` asks. */
export function permits(have: Level, need: Level): boolean {
  return RANK[have] >= RANK[need];
}

/** The levels a date can be set to. 'all' would do nothing: a date only ever makes a day stricter. */
export type DateLevel = Exclude<Level, 'all'>;

export interface AvailabilitySchedule {
  /** IANA zone the weekly hours and dates are read in. */
  timezone: string;
  /** `WEEK_HOURS` levels, Monday 00:00-01:00 local first. */
  weekly: Level[];
  /** Whole local days (YYYY-MM-DD) and their level. The stricter of a date's level and each of its
   *  weekly hours applies. */
  dates: Record<string, DateLevel>;
}

/** A schedule with nothing restricted. */
export function openSchedule(timezone: string): AvailabilitySchedule {
  return { timezone, weekly: Array.from({ length: WEEK_HOURS }, () => 'all' as Level), dates: {} };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A schedule made well-formed: 168 known levels (missing hours 'all'), known date levels, real dates. */
export function normalizeSchedule(s: Partial<AvailabilitySchedule> | null | undefined, fallbackTz: string): AvailabilitySchedule {
  const timezone = typeof s?.timezone === 'string' && s.timezone ? s.timezone : fallbackTz;
  const weekly = Array.from({ length: WEEK_HOURS }, (_, i) => {
    const v = s?.weekly?.[i];
    return v === 'none' || v === 'shift' ? v : ('all' as Level);
  });
  const dates: Record<string, DateLevel> = {};
  for (const [d, v] of Object.entries(s?.dates ?? {})) {
    if (DATE_RE.test(d) && (v === 'none' || v === 'shift')) dates[d] = v;
  }
  return { timezone, weekly, dates };
}

/** Nothing is restricted: the planners treat this exactly as having no schedule. */
export function isUnrestricted(s: AvailabilitySchedule | null | undefined): boolean {
  return !s || (s.weekly.every(l => l === 'all') && Object.keys(s.dates).length === 0);
}

/** How far a compiled schedule reaches past its start by default, and how much more each extension adds. */
const DEFAULT_DAYS = 120;

/** A schedule laid out as spans over [from, to). Extended on demand (`ensureCovers`). */
export interface CompiledAvailability {
  schedule: AvailabilitySchedule;
  from: number;
  to: number;
  /** Times where the level is below 'all': no build or prestige. */
  belowAll: Blocked;
  /** Times where the level is below 'shift' ('none'): nothing at all. */
  belowShift: Blocked;
  /** Dates read in another zone than `schedule`'s, laid on top (the stricter wins): Chain Finder's player
   *  dates over a table's Pacific week (lib/availability/SPLIT.md §7). */
  overlay?: DateOverlay;
  /** Every weekly hour is Available: only dates restrict (a table built for always available, with dates). */
  weekOpen: boolean;
}

/** Whole dates in their own zone, laid over a schedule (`CompiledAvailability.overlay`). */
export interface DateOverlay {
  timezone: string;
  dates: Record<string, DateLevel>;
}

function layOut(schedule: AvailabilitySchedule, from: number, days: number, overlay?: DateOverlay): CompiledAvailability {
  const { timezone: tz, weekly, dates } = schedule;
  const all = Object.keys(dates);
  const none = all.filter(d => dates[d] === 'none');
  const extraAll = overlay ? daySpans(Object.keys(overlay.dates), overlay.timezone) : [];
  const extraNone = overlay ? daySpans(Object.keys(overlay.dates).filter(d => overlay.dates[d] === 'none'), overlay.timezone) : [];
  return {
    schedule,
    from,
    // weeklySpans covers from the day before `from` to `days + 1` after; only promise `days`.
    to: from + days * 86400,
    belowAll: mergeBlocked([...weeklySpans(h => weekly[h] !== 'all', tz, from, days), ...daySpans(all, tz), ...extraAll]),
    belowShift: mergeBlocked([...weeklySpans(h => weekly[h] === 'none', tz, from, days), ...daySpans(none, tz), ...extraNone]),
    ...(overlay && Object.keys(overlay.dates).length ? { overlay } : {}),
    weekOpen: weekly.every(l => l === 'all'),
  };
}

/**
 * The schedule laid out from `from` on, or undefined when it restricts nothing (so every caller's
 * "no schedule" fast path also covers an all-available one).
 */
export function compileAvailability(
  schedule: AvailabilitySchedule | null | undefined,
  from: number,
  days = DEFAULT_DAYS,
  overlay?: DateOverlay
): CompiledAvailability | undefined {
  const withOverlay = !!overlay && Object.keys(overlay.dates).length > 0;
  if (!withOverlay && (!schedule || isUnrestricted(schedule))) return undefined;
  return layOut(schedule ?? openSchedule(overlay!.timezone), from, days, withOverlay ? overlay : undefined);
}

/** Make `c` reach `t` (and a margin past it), laying out more weeks in place when it doesn't. Spans are
 *  a cache of the schedule, so growing them in place changes no answer. */
function ensureCovers(c: CompiledAvailability, t: number): void {
  if (t < c.to - 14 * 86400) return;
  const days = Math.ceil((Math.max(t, c.to) - c.from) / 86400) + DEFAULT_DAYS;
  const grown = layOut(c.schedule, c.from, days, c.overlay);
  c.to = grown.to;
  c.belowAll = grown.belowAll;
  c.belowShift = grown.belowShift;
}

/** The spans that block what `need` asks for, laid out at least as far as `t`. */
export function blockedThrough(c: CompiledAvailability, t: number, need: Level): Blocked {
  ensureCovers(c, t);
  return blockedFor(c, need) ?? [];
}

/** The spans that block what `need` asks for. */
function blockedFor(c: CompiledAvailability, need: Level): Blocked | undefined {
  return need === 'all' ? c.belowAll : need === 'shift' ? c.belowShift : undefined;
}

/** The level at `t`. 'all' without a schedule. */
export function levelAt(c: CompiledAvailability | undefined, t: number): Level {
  if (!c) return 'all';
  ensureCovers(c, t);
  if (spanAt(t, c.belowShift)) return 'none';
  if (spanAt(t, c.belowAll)) return 'shift';
  return 'all';
}

/** The first moment at or after `t` whose level permits `need`. */
export function nextAllowedAt(c: CompiledAvailability | undefined, t: number, need: Level): number {
  if (!c || need === 'none') return t;
  ensureCovers(c, t);
  return nextFree(t, blockedFor(c, need));
}

/** Seconds of [a, b) whose level permits `need`. */
export function allowedSecondsBetween(c: CompiledAvailability | undefined, a: number, b: number, need: Level): number {
  if (!c || need === 'none') return Math.max(0, b - a);
  ensureCovers(c, b);
  return freeSecondsBetween(a, b, blockedFor(c, need));
}

/** The moment after spending `seconds` of time permitting `need`, from `t`. */
export function advanceAllowed(c: CompiledAvailability | undefined, t: number, seconds: number, need: Level): number {
  if (!c || need === 'none') return t + Math.max(0, seconds);
  // Covering `t + seconds` is not enough when blocked time lies between; grow until the answer is covered.
  ensureCovers(c, t + seconds);
  for (;;) {
    const at = advanceFree(t, seconds, blockedFor(c, need));
    if (at < c.to - 14 * 86400) return at;
    const before = c.to;
    ensureCovers(c, at);
    if (c.to === before) return at;
  }
}

/** The moment by which something due at `t` must happen when it needs `need`: `t` itself when `t`
 *  permits it, else the start of the blocked stretch `t` is in. */
export function lastAllowedBefore(c: CompiledAvailability | undefined, t: number, need: Level): number {
  if (!c || need === 'none') return t;
  ensureCovers(c, t);
  return lastFreeBefore(t, blockedFor(c, need));
}

/** Why `t` doesn't permit `need`: the blocked stretch it is in and whether a date caused it. Null when
 *  it does permit it. */
export interface BlockReason {
  span: [number, number];
  /** The schedule's date that blocks `t`, when one does (else the weekly hours do). */
  date?: string;
}

export function blockReasonAt(c: CompiledAvailability | undefined, t: number, need: Level): BlockReason | null {
  if (!c || need === 'none') return null;
  ensureCovers(c, t);
  const span = spanAt(t, blockedFor(c, need));
  if (!span) return null;
  const date = localDateOf(t, c.schedule.timezone);
  const dl = c.schedule.dates[date];
  return { span: [span[0], span[1]], ...(dl && !permits(dl, need) ? { date } : {}) };
}
