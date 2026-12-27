/**
 * Date ranges over a schedule's whole dates (`AvailabilitySchedule.dates`). A schedule keeps one entry
 * per date; these let the editor add a vacation week in one go and show it back as one range.
 */
import { nextDate } from './localTime';
import type { DateLevel } from './schedule';

/** The longest range added at once: a year, so a mistyped year can't add thousands of dates. */
export const MAX_RANGE_DAYS = 366;

/** Every YYYY-MM-DD date from `from` to `to`, both included (either order); [] past `MAX_RANGE_DAYS`. */
export function datesBetween(from: string, to: string = from): string[] {
  if (to < from) [from, to] = [to, from];
  const out: string[] = [];
  for (let d = from; d <= to; d = nextDate(d)) {
    if (out.length === MAX_RANGE_DAYS) return [];
    out.push(d);
  }
  return out;
}

/** A run of consecutive dates at one level. */
export interface DateRun {
  from: string;
  to: string;
  level: DateLevel;
  dates: string[];
}

/** A schedule's dates as runs of consecutive days at the same level, earliest first. */
export function dateRuns(dates: Record<string, DateLevel>): DateRun[] {
  const runs: DateRun[] = [];
  for (const date of Object.keys(dates).sort()) {
    const level = dates[date];
    const last = runs[runs.length - 1];
    if (last && last.level === level && nextDate(last.to) === date) {
      last.to = date;
      last.dates.push(date);
    } else runs.push({ from: date, to: date, level, dates: [date] });
  }
  return runs;
}
