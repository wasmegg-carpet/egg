import { describe, expect, it } from 'vitest';
import { dateRuns, datesBetween, MAX_RANGE_DAYS } from './dates';

describe('datesBetween', () => {
  it('lists a single date, a range across a month end, and a range given backwards', () => {
    expect(datesBetween('2026-12-25')).toEqual(['2026-12-25']);
    expect(datesBetween('2026-12-29', '2027-01-02')).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(datesBetween('2027-01-02', '2026-12-31')).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('refuses a range longer than a year', () => {
    expect(datesBetween('2026-01-01', '2026-12-31')).toHaveLength(365);
    expect(datesBetween('2026-01-01', '2027-12-31')).toEqual([]);
    expect(MAX_RANGE_DAYS).toBe(366);
  });
});

describe('dateRuns', () => {
  it('groups consecutive dates at the same level', () => {
    const runs = dateRuns({
      '2026-12-31': 'none',
      '2026-12-29': 'none',
      '2026-12-30': 'none',
      '2027-01-01': 'shift',
      '2027-01-05': 'shift',
      '2026-11-26': 'none',
    });
    expect(runs.map(r => [r.from, r.to, r.level, r.dates.length])).toEqual([
      ['2026-11-26', '2026-11-26', 'none', 1],
      ['2026-12-29', '2026-12-31', 'none', 3],
      ['2027-01-01', '2027-01-01', 'shift', 1],
      ['2027-01-05', '2027-01-05', 'shift', 1],
    ]);
  });
});
