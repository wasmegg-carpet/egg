import { describe, expect, it } from 'vitest';
import { isOneDayBuild } from './routeFinder';
import {
  ONE_DAY_FILE,
  oneDayRow,
  oneDaySetFor,
  oneDayStale,
  oneDayTarget,
  readOneDayBuilds,
  SALE_START_HOUR,
  type OneDayBuilds,
} from './oneDayBuilds';
import { loadSpecTable } from './specTable';
import { readTable, tablePeak } from './table';
import { packOneDayBuilds } from '@/buildTable/oneDayPack';
import { packTable } from '@/buildTable/pack';
import { currentColleggtibles } from './colleggtibleChanges';
import { LATEST_SIM_CHANGE } from './simChanges';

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

  describe('packed as a table for the store', () => {
    const file: OneDayBuilds = {
      version: 1,
      builtAt: new Date().toISOString(),
      simVersion: 'abcdef12',
      simChange: LATEST_SIM_CHANGE,
      startHour: SALE_START_HOUR,
      earnings: ['lunar-totem-4-3'],
      cteBonus: 128.71,
      doubleEarnings: true,
      colleggtibles: currentColleggtibles(),
      sets: [
        {
          delivery: ['quantum-metronome-4-3', 'interstellar-compass-4-3', 'gusset-4-3', 'lunar-totem-4-3'],
          deliveryKey: '00000000',
          peak: 3.3e12,
          te: 319,
        },
      ],
    };
    const packed = packOneDayBuilds(file);

    it('reads back the same answers', () => {
      expect(readOneDayBuilds(packed.buffer)).toEqual(file);
    });

    it('passes the checks the store makes of a table, and is no table anything would pick', () => {
      const { header, lookup } = readTable(packed.buffer);
      expect(header.version).toBe(1);
      expect([header.from, header.to, header.slots]).toEqual([0, 0, 1]);
      expect(header.delivery).toBeUndefined();
      expect(header.deliveryKey).toBeUndefined();
      const [b] = lookup(0, SALE_START_HOUR)!;
      expect(b.sales).toBeLessThan(16);
      expect(b.saleEnd).toBeGreaterThanOrEqual(b.waitStart);
      expect(b.peakELR).toBeGreaterThan(0);
      // The store serves (and accepts) a `table-` name only as table-<name>-te<from>-<to>.bin.gz.
      expect(ONE_DAY_FILE).toMatch(/^table-[A-Za-z0-9_.-]+-te\d+-\d+\.bin\.gz$/);
    });

    it('finds no answers in an ordinary table', () => {
      const build = { sales: 1, tier13: false, waitStart: 0, saleEnd: 1, peakELR: 1, delivered: [0, 0, 0, 0, 0] };
      const plain = packTable({ version: 1, from: 200, to: 200 }, [{ te: 200, h: 0, builds: [build] }]);
      expect(readOneDayBuilds(plain.buffer)).toBeNull();
    });

    it('goes stale with a new colleggtible or a simulator change', () => {
      expect(oneDayStale(file)).toEqual([]);
      const { pegg: _, ...without } = file.colleggtibles;
      expect(oneDayStale({ ...file, colleggtibles: without })).toEqual(['pegg']);
      expect(oneDayStale({ ...file, colleggtibles: { ...file.colleggtibles, pegg: 1.01 } })).toEqual(['pegg']);
      expect(oneDayStale({ ...file, simChange: 'nope', simVersion: 'nope', builtAt: '2026-01-01T00:00:00Z' }).length).toBeGreaterThan(0);
    });
  });
});
