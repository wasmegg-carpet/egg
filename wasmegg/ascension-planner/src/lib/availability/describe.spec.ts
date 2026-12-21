import { describe, expect, it } from 'vitest';
import { describeSchedule } from './describe';
import { openSchedule } from './schedule';

describe('describeSchedule', () => {
  it('says always available when nothing is set', () => {
    expect(describeSchedule(openSchedule('UTC'))).toBe('Always available');
  });

  it('reads the test schedule as nights daily and work weekdays', () => {
    const s = openSchedule('UTC');
    for (let d = 0; d < 7; d++) {
      for (const h of [22, 23, 0, 1, 2, 3, 4, 5]) s.weekly[d * 24 + h] = 'shift';
      if (d < 5) for (let h = 9; h < 17; h++) s.weekly[d * 24 + h] = 'none';
    }
    s.dates['2026-12-25'] = 'none';
    expect(describeSchedule(s)).toBe('Shifts only 10 PM–6 AM daily · Unavailable 9 AM–5 PM weekdays · 1 date');
  });

  it('falls back to hours a week for an irregular week', () => {
    const s = openSchedule('UTC');
    s.weekly[3] = 'none';
    s.weekly[50] = 'none';
    expect(describeSchedule(s)).toBe('Unavailable 2 h a week');
  });
});
