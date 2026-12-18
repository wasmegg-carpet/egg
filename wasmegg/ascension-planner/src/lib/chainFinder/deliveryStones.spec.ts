import { describe, expect, it } from 'vitest';
import { createEmptyStonePool } from '@/auto/loadout';
import { tableGear } from '@/buildTable/header';
import { maxedContext, MAXED_DELIVERY } from '@/buildTable/maxedAccount';
import { bestDeliveryStones } from '@/buildTable/stones';
import { k3Record } from '@/buildTable/task';
import { compareDeliveryStones, storeTableImperfect } from './deliveryStones';

const k3 = k3Record(maxedContext());
const perfectHeader = { ...tableGear(maxedContext()), k3: { research: k3.research } };

const poolWith = (tachyon: Record<2 | 3 | 4, number>, quantum: Record<2 | 3 | 4, number>) => {
  const pool = createEmptyStonePool();
  pool.tachyon = tachyon;
  pool.quantum = quantum;
  return pool;
};

describe('delivery stones against a table', () => {
  it('says nothing when the save has perfect stones for a perfect table', () => {
    expect(compareDeliveryStones(poolWith({ 2: 0, 3: 0, 4: 20 }, { 2: 0, 3: 0, 4: 12 }), perfectHeader)).toBeNull();
    // A header from before stones were recorded is a perfect one.
    const { stones: _, ...old } = perfectHeader;
    expect(compareDeliveryStones(poolWith({ 2: 0, 3: 0, 4: 12 }, { 2: 0, 3: 0, 4: 12 }), old)).toBeNull();
  });

  it('compares weaker stones, with a lower delivery rate at the waiting research', () => {
    const c = compareDeliveryStones(poolWith({ 2: 12, 3: 0, 4: 0 }, { 2: 0, 3: 0, 4: 0 }), perfectHeader)!;
    expect(c.mine.tachyon).toEqual({ 2: 12, 3: 0, 4: 0 });
    expect(c.table.tachyon).toEqual({ 2: 0, 3: 0, 4: 12 });
    expect(c.mineRate).toBeGreaterThan(0);
    expect(c.mineRate!).toBeLessThan(c.tableRate!);
  });

  it("compares a save's stones with a table built on someone else's", () => {
    const theirs = bestDeliveryStones(poolWith({ 2: 12, 3: 0, 4: 0 }, { 2: 0, 3: 0, 4: 0 }));
    const header = { ...tableGear(maxedContext(MAXED_DELIVERY, false, theirs)), k3: { research: k3.research } };
    const c = compareDeliveryStones(poolWith({ 2: 0, 3: 0, 4: 12 }, { 2: 0, 3: 0, 4: 12 }), header)!;
    expect(c.mineRate!).toBeGreaterThan(c.tableRate!);
    // Without the waiting research there is no rate to show, only the stones.
    const bare = compareDeliveryStones(poolWith({ 2: 0, 3: 0, 4: 12 }, { 2: 0, 3: 0, 4: 12 }), {
      ...header,
      k3: undefined,
    })!;
    expect(bare.mineRate).toBeNull();
  });

  it('flags a store table off perfect stones, but not an account gear table', () => {
    expect(storeTableImperfect(perfectHeader)).toBe(false);
    expect(storeTableImperfect({})).toBe(false);
    const weak = tableGear(
      maxedContext(MAXED_DELIVERY, false, bestDeliveryStones(poolWith({ 2: 0, 3: 12, 4: 0 }, { 2: 0, 3: 0, 4: 12 })))
    );
    expect(storeTableImperfect(weak)).toBe(true);
    expect(storeTableImperfect({ ...weak, gear: {} as never })).toBe(false);
  });
});
