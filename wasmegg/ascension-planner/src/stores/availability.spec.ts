import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAvailabilityStore } from './availability';

describe('availability store', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('starts off and open, so planners plan as before', () => {
    const s = useAvailabilityStore();
    expect(s.enabled).toBe(false);
    expect(s.active).toBeNull();
    expect(s.activeKey).toBe('');
    expect(s.compiledFrom(1_800_000_000)).toBeUndefined();
  });

  it('is active only when on and something is restricted', () => {
    const s = useAvailabilityStore();
    s.enabled = true;
    expect(s.active).toBeNull(); // on, but nothing restricted
    const weekly = [...s.schedule.weekly];
    weekly[0] = 'none';
    s.setSchedule({ ...s.schedule, weekly });
    expect(s.active?.weekly[0]).toBe('none');
    expect(s.activeKey).not.toBe('');
    const c = s.compiledFrom(1_800_000_000);
    expect(c).toBeDefined();
    // Plain data, safe to post to a worker.
    expect(() => structuredClone(c)).not.toThrow();
    s.enabled = false;
    expect(s.active).toBeNull();
  });

  it('normalizes what it is given', () => {
    const s = useAvailabilityStore();
    s.setSchedule({ timezone: 'America/Chicago', weekly: ['shift'], dates: { bad: 'none', '2026-12-25': 'shift' } });
    expect(s.schedule.weekly).toHaveLength(168);
    expect(s.schedule.dates).toEqual({ '2026-12-25': 'shift' });
    expect(s.enabled).toBe(true);
  });

  it('turns itself on when the schedule is edited', async () => {
    const s = useAvailabilityStore();
    const weekly = [...s.schedule.weekly];
    weekly[5] = 'shift';
    s.schedule = { ...s.schedule, weekly };
    await Promise.resolve();
    expect(s.enabled).toBe(true);
  });
});
