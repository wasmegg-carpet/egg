import { describe, expect, it } from 'vitest';
import { checkPacked, packTable, unpackTable, type Cell } from './pack';

const build = (n: number) => ({
  sales: 1 + (n % 3),
  tier13: n % 2 === 0,
  waitStart: 1000 + n,
  saleEnd: 2000 + n,
  peakELR: 3.5 + n,
  delivered: [1, 2, 3, 4, 5].map(e => e * 1e9 + n),
  // Written last, the way cell.ts writes it: checkPacked compares JSON, so key order matters.
  ...(n % 5 === 0 ? { humilityFirst: true } : {}),
});

/** A buy-now build (sales 0, flag 32), as cell.ts writes it. */
const buyNowBuild = (n: number, tier13: boolean) => ({
  sales: 0,
  tier13,
  waitStart: 1800 + n,
  saleEnd: 1800 + n,
  peakELR: 3.5 + n,
  delivered: [1, 2, 3, 4, 5].map(e => e * 1e9 + n),
  buyNow: true,
});

describe('unpackTable', () => {
  it('reads back every cell packTable was given, empty ones included', () => {
    const cells: Cell[] = [];
    for (let te = 50; te <= 52; te++)
      for (let h = 0; h < 168; h++) cells.push({ te, h, builds: h === 5 ? [] : [build(te + h), build(te * h)] });
    const bytes = packTable({ version: 1, from: 50, to: 52 }, cells);
    const back = unpackTable(bytes);
    expect(back.header).toMatchObject({ version: 1, from: 50, to: 52, slots: 2 });
    expect(back.cells).toEqual(cells);
    expect(() => checkPacked(bytes, cells)).not.toThrow();
  });

  it('reads back buy-now builds, beside cells with more or fewer builds', () => {
    const cells: Cell[] = [
      { te: 300, h: 0, builds: [build(1), build(2), build(3)] },
      { te: 300, h: 1, builds: [buyNowBuild(4, false), build(4)] },
      { te: 300, h: 2, builds: [buyNowBuild(5, true)] },
    ];
    const bytes = packTable({ version: 1, from: 300, to: 300 }, cells);
    const back = unpackTable(bytes);
    expect(back.header.slots).toBe(3);
    expect(back.cells.filter(c => c.h <= 2)).toEqual(cells);
    expect(() => checkPacked(bytes, cells)).not.toThrow();
  });

  it('refuses a file cut short or not a table', () => {
    const bytes = packTable({ version: 1, from: 120, to: 120 }, [{ te: 120, h: 0, builds: [build(1)] }]);
    expect(() => unpackTable(bytes.subarray(0, bytes.length - 8))).toThrow(/incomplete/);
    expect(() => unpackTable(new TextEncoder().encode('<html>not a table</html>'))).toThrow(/not a precomputed table/);
  });
});

describe('packed saleEnd', () => {
  const packed = (waitStart: number, saleEnd: number) => {
    const cells: Cell[] = [{ te: 120, h: 0, builds: [{ ...build(1), waitStart, saleEnd }] }];
    const bytes = packTable({ version: 1, from: 120, to: 120 }, cells);
    expect(() => checkPacked(bytes, cells)).not.toThrow();
    return unpackTable(bytes).cells[0].builds[0].saleEnd;
  };

  it('is waitStart when only rounding short of it', () => {
    // The first build of a real table the store refused.
    expect(packed(462914.10149833834, 462914.10147976875)).toBe(462914.10149833834);
  });

  it('is left alone when later, or really earlier', () => {
    expect(packed(1000, 2000)).toBe(2000);
    expect(packed(2000, 1000)).toBe(1000);
  });
});
