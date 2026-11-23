/**
 * Blocked spans: sorted, merged `[start, end)` unix-second ranges. Shared by the availability schedule
 * (`schedule.ts`) and Chain Finder's prestige filters (`lib/instantSearch/routeFinder.ts` re-exports these).
 */

/** [start, end) unix-second spans, sorted, none touching another. */
export type Blocked = [number, number][];

/** Spans sorted and joined where they touch or overlap. */
export function mergeBlocked(spans: Blocked): Blocked {
  const out: Blocked = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (!(b > a)) continue;
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Index of the last span starting at or before `t`, or -1 (by halving). */
export function spanIndexAt(t: number, blocked: Blocked): number {
  let lo = 0;
  let hi = blocked.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (blocked[mid][0] <= t) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
}

/** The span `t` falls in, or null. */
export function spanAt(t: number, blocked: Blocked | undefined): [number, number] | null {
  if (!blocked?.length) return null;
  const i = spanIndexAt(t, blocked);
  return i >= 0 && t < blocked[i][1] ? blocked[i] : null;
}

/** The first moment at or after `t` outside every blocked span (by halving: blocked hours over a
 *  plan's years are a few thousand spans). Spans never touch, so one step out is enough. */
export function nextAllowed(t: number, blocked: Blocked | undefined): number {
  const span = spanAt(t, blocked);
  return span ? span[1] : t;
}

/** Seconds of [a, b) outside every blocked span. */
export function freeSecondsBetween(a: number, b: number, blocked: Blocked | undefined): number {
  if (!(b > a)) return 0;
  if (!blocked?.length) return b - a;
  let free = b - a;
  for (let i = Math.max(0, spanIndexAt(a, blocked)); i < blocked.length && blocked[i][0] < b; i++) {
    const lo = Math.max(a, blocked[i][0]);
    const hi = Math.min(b, blocked[i][1]);
    if (hi > lo) free -= hi - lo;
  }
  return free;
}

/** The moment after spending `seconds` of free time from `t` (blocked time passes without counting).
 *  With `seconds` 0, the first free moment at or after `t`. */
export function advanceFree(t: number, seconds: number, blocked: Blocked | undefined): number {
  let at = nextAllowed(t, blocked);
  if (!blocked?.length) return at + Math.max(0, seconds);
  let left = Math.max(0, seconds);
  let i = spanIndexAt(at, blocked) + 1;
  while (i < blocked.length && left > 0) {
    const room = blocked[i][0] - at;
    if (left <= room) break;
    left -= room;
    at = blocked[i][1];
    i++;
  }
  return at + left;
}

/** The end of the free time `t` is in or the start of the span it is in: the moment by which something
 *  due at `t` has to be done when it can only be done in free time. `t` itself when `t` is free. */
export function lastFreeBefore(t: number, blocked: Blocked | undefined): number {
  const span = spanAt(t, blocked);
  return span ? span[0] : t;
}
