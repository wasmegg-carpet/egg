import { describe, expect, it } from 'vitest';
import { isOneDayBuild } from './routeFinder';
import { oneDayRow, oneDaySetFor, oneDayTarget, SALE_START_HOUR, type OneDayBuilds } from './oneDayBuilds';
import { loadSpecTable } from './specTable';
import { tablePeak } from './table';

const table = await loadSpecTable();

describe('one-day builds', () => {
  it("reads the table's lowest Friday 9:00 row that makes one", () => {
    const peak = tablePeak(table)!;
    const row = oneDayRow(table.lookup, table.header.from, table.header.to, peak)!;
    // The specs' table (doubler off) needs more TE than the ~320 a doubler-on build does.
    expect(row).toBeGreaterThan(300);
    expect(row).toBeLessThan(360);
    const ok = (te: number) => table.lookup(te, SALE_START_HOUR)!.some(b => isOneDayBuild(b, peak));
    expect(ok(row)).toBe(true);
    expect(ok(row - 1)).toBe(false);
    expect(oneDayRow(table.lookup, table.header.from, table.header.to, undefined)).toBeNull();
  });

  it("adds the player's earnings shortfall, rounded up", () => {
    expect(oneDayTarget(319, 0)).toBe(319);
    expect(oneDayTarget(319, 2.34)).toBe(322);
    expect(oneDayTarget(319, 3)).toBe(322);
    expect(oneDayTarget(489, 5)).toBe(490);
  });

  it('matches a delivery set by its metronome, compass and gusset', () => {
    const file = {
      sets: [
        { delivery: ['quantum-metronome-4-3', 'interstellar-compass-4-3', 'gusset-4-3', 'lunar-totem-4-3'], te: 319 },
        { delivery: ['quantum-metronome-4-3', 'interstellar-compass-4-3', 'gusset-4-2', 'lunar-totem-4-3'], te: 324 },
      ],
    } as unknown as OneDayBuilds;
    expect(oneDaySetFor(file, ['gusset-4-2', 'quantum-metronome-4-3', 'interstellar-compass-4-3', 'ship-in-a-bottle-4-3'])?.te).toBe(324);
    expect(oneDaySetFor(file, ['quantum-metronome-4-0', 'interstellar-compass-4-3', 'gusset-4-3'])).toBeNull();
    expect(oneDaySetFor(file, [])).toBeNull();
  });
});
