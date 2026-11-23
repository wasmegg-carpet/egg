/**
 * Chain Finder's filters as the finder reads them: unix-second spans no prestige may start in
 * (routeFinder.ts `FindOptions.avoid`). Days to avoid and weekly blocked hours are both read in the
 * time zone the user picked, daylight saving included. The local-time helpers live in
 * `lib/availability/localTime.ts`, shared with the availability schedule.
 */
import { mergeBlocked, type Blocked } from '@/lib/availability/spans';
import { HOURS_HORIZON_DAYS, WEEK_HOURS, daySpans, weeklySpans } from '@/lib/availability/localTime';

export { localTime, WEEK_HOURS, HOURS_HORIZON_DAYS, nextDate, weekdayOf } from '@/lib/availability/localTime';

/** Days (YYYY-MM-DD) as merged spans, each from its midnight to the next in `tz`. */
export function avoidBlocked(dates: string[], tz: string): Blocked {
  return mergeBlocked(daySpans(dates, tz));
}

/**
 * Weekly blocked hours (indices into the week, `WEEK_HOURS`) as merged spans in `tz`, for every day
 * from the one before `from` to `days` after it. On the two days a year the clocks change, each hour
 * is placed by the clock (so the 2 AM hour that doesn't exist blocks nothing).
 */
export function hoursBlocked(hours: number[], tz: string, from: number, days = HOURS_HORIZON_DAYS): Blocked {
  if (!hours.length) return [];
  const set = new Set(hours.filter(i => i >= 0 && i < WEEK_HOURS));
  return mergeBlocked(weeklySpans(h => set.has(h), tz, from, days));
}
