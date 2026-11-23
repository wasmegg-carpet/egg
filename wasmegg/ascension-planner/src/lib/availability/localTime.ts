/**
 * Local weeks and days as unix spans, daylight saving included. Moved from
 * `lib/instantSearch/blockedTime.ts` (which re-exports these) so the availability schedule and Chain
 * Finder lay out hours the same way.
 */
import { getLocalTimestampInTimezone, getTimezoneOffsetAt } from 'lib/planners/events';
import { formatUnixToDateInput } from '@/lib/format';
import type { Blocked } from './spans';

/**
 * A local date and time in `tz` as a unix second, right on the days the clocks change.
 * `getLocalTimestampInTimezone` (lib/events.ts) takes the zone's offset at the wrong instant, so a
 * time in the hours just after a change comes out an hour off (7:00 AM on spring-forward morning reads
 * as 8:00 AM). Midnights are unaffected, the changes being at 2 AM. This takes the offset again at the
 * instant found, which settles it. A time the clocks skip lands an hour later.
 */
export function localTime(date: string, time: string, tz: string): number {
  const first = getLocalTimestampInTimezone(date, time, tz);
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, min) / 1000;
  return wall - getTimezoneOffsetAt(tz, first);
}

/** Hours in a week: weekly hours are indices 0-167, Monday 00:00-01:00 first. */
export const WEEK_HOURS = 168;

/** How far ahead weekly hours are laid out by default. A route to 490 from low in the game can take
 *  years; past this its prestiges are not held. */
export const HOURS_HORIZON_DAYS = 5 * 366;

/** The day after a YYYY-MM-DD date. */
export function nextDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** A YYYY-MM-DD date's weekday, Monday 0 to Sunday 6. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** The local date (YYYY-MM-DD) a unix second falls on in `tz`. */
export function localDateOf(t: number, tz: string): string {
  return formatUnixToDateInput(t, tz);
}

/** Days (YYYY-MM-DD) as spans, each from its midnight to the next in `tz` (unmerged). */
export function daySpans(dates: string[], tz: string): Blocked {
  return dates.map(d => [getLocalTimestampInTimezone(d, '00:00', tz), getLocalTimestampInTimezone(nextDate(d), '00:00', tz)]);
}

/**
 * The weekly hours `pick` chooses (indices into the week, `WEEK_HOURS`) as spans in `tz` (unmerged),
 * for every day from the one before `from` to `days` after it. On the two days a year the clocks
 * change, each hour is placed by the clock (so the 2 AM hour that doesn't exist blocks nothing).
 */
export function weeklySpans(pick: (hour: number) => boolean, tz: string, from: number, days: number): Blocked {
  const byDay = Array.from({ length: 7 }, () => [] as number[]);
  for (let i = 0; i < WEEK_HOURS; i++) if (pick(i)) byDay[Math.floor(i / 24)].push(i % 24);
  if (!byDay.some(d => d.length)) return [];
  const spans: Blocked = [];
  let date = formatUnixToDateInput(from - 86400, tz);
  let dayStart = getLocalTimestampInTimezone(date, '00:00', tz);
  for (let n = 0; n <= days + 1; n++) {
    const next = nextDate(date);
    const nextStart = getLocalTimestampInTimezone(next, '00:00', tz);
    const plain = nextStart - dayStart === 86400;
    for (const h of byDay[weekdayOf(date)]) {
      const a = plain ? dayStart + h * 3600 : localTime(date, `${String(h).padStart(2, '0')}:00`, tz);
      const b = h === 23 ? nextStart : plain ? a + 3600 : localTime(date, `${String(h + 1).padStart(2, '0')}:00`, tz);
      if (b > a) spans.push([a, b]);
    }
    date = next;
    dayStart = nextStart;
  }
  return spans;
}
