/**
 * One-line summaries of a schedule, for collapsed inputs ("Shifts only 10 PM–6 AM daily · Unavailable
 * 9 AM–5 PM weekdays · 2 dates").
 */
import type { AvailabilitySchedule, Level } from './schedule';

const LABEL: Record<Exclude<Level, 'all'>, string> = { shift: 'Shifts only', none: 'Unavailable' };

const hour = (h: number) =>
  new Date(Date.UTC(2024, 0, 1, h % 24)).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: 'UTC' });

/** A day's hours at `level` as [start, end) runs; a run reaching midnight continues into the next day. */
function runsOf(weekly: Level[], day: number, level: Level): [number, number][] {
  const runs: [number, number][] = [];
  for (let h = 0; h < 24; h++) {
    if (weekly[day * 24 + h] !== level) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === h) last[1] = h + 1;
    else runs.push([h, h + 1]);
  }
  return runs;
}

/** Runs joined across midnight: a 22-24 run followed by the next day's 0-6 run reads as 10 PM–6 AM. */
function dayPattern(weekly: Level[], day: number, level: Level): string {
  const runs = runsOf(weekly, day, level);
  const next = runsOf(weekly, (day + 1) % 7, level);
  const prev = runsOf(weekly, (day + 6) % 7, level);
  const parts: string[] = [];
  for (const [a, b] of runs) {
    // The start of a run carried over from the previous evening is shown with that evening.
    if (a === 0 && prev.some(([, pb]) => pb === 24)) continue;
    let end = b;
    if (b === 24) {
      const carry = next.find(([na]) => na === 0);
      if (carry) end = 24 + carry[1];
    }
    parts.push(`${hour(a)}–${hour(end)}`);
  }
  return parts.join(', ');
}

function levelSummary(weekly: Level[], level: Exclude<Level, 'all'>): string | null {
  const days = Array.from({ length: 7 }, (_, d) => dayPattern(weekly, d, level));
  const count = weekly.filter(l => l === level).length;
  if (!count) return null;
  if (days.every(p => p === days[0]) && days[0]) return `${LABEL[level]} ${days[0]} daily`;
  if (days.slice(0, 5).every(p => p === days[0]) && days[0] && days.slice(5).every(p => !p)) return `${LABEL[level]} ${days[0]} weekdays`;
  return `${LABEL[level]} ${count} h a week`;
}

export function describeSchedule(s: AvailabilitySchedule): string {
  const parts = [levelSummary(s.weekly, 'shift'), levelSummary(s.weekly, 'none')].filter(Boolean) as string[];
  const n = Object.keys(s.dates).length;
  if (n) parts.push(`${n} date${n === 1 ? '' : 's'}`);
  return parts.length ? parts.join(' · ') : 'Always available';
}
