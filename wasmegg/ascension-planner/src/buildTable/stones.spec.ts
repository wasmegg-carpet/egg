import { describe, expect, it } from 'vitest';
import { createEmptyStonePool } from '@/auto/loadout';
import { tableGear } from './header';
import { maxedContext, MAXED_DELIVERY } from './maxedAccount';
import {
  bestDeliveryStones,
  deliveryStonesKey,
  familyStonesText,
  headerDeliveryStones,
  isPerfectDeliveryStones,
  perfectDeliveryStones,
} from './stones';

describe('delivery stones', () => {
  it("takes a pool's best 12 of each family, highest tier first", () => {
    const pool = createEmptyStonePool();
    pool.tachyon = { 2: 30, 3: 5, 4: 9 };
    pool.quantum = { 2: 4, 3: 0, 4: 0 };
    const best = bestDeliveryStones(pool);
    expect(best.tachyon).toEqual({ 2: 0, 3: 3, 4: 9 });
    expect(best.quantum).toEqual({ 2: 4, 3: 0, 4: 0 });
    expect(familyStonesText(best, 'tachyon')).toBe('9 T4 + 3 T3');
    expect(familyStonesText(createEmptyStonePool(), 'quantum')).toBe('none');
  });

  it('calls 12 T4 of each perfect, and keys only the others', () => {
    const pool = createEmptyStonePool();
    pool.tachyon[4] = 40;
    pool.quantum[4] = 12;
    expect(isPerfectDeliveryStones(bestDeliveryStones(pool))).toBe(true);
    expect(deliveryStonesKey(perfectDeliveryStones())).toBe('');
    expect(deliveryStonesKey(undefined)).toBe('');
    pool.quantum = { 2: 0, 3: 2, 4: 10 };
    expect(deliveryStonesKey(bestDeliveryStones(pool))).toBe('t4x12-q4x10t3x2');
  });

  it("reads a header's stones, and a header without them as perfect", () => {
    expect(isPerfectDeliveryStones(headerDeliveryStones(undefined))).toBe(true);
    const h = headerDeliveryStones({
      'lunar-stone-4': 12,
      'tachyon-stone-4': 7,
      'tachyon-stone-2': 5,
      'quantum-stone-3': 12,
    });
    expect(h.tachyon).toEqual({ 2: 5, 3: 0, 4: 7 });
    expect(h.quantum).toEqual({ 2: 0, 3: 12, 4: 0 });
  });

  it("records a save's tachyon and quantum in the header, lunar and shell kept perfect", () => {
    const pool = createEmptyStonePool();
    pool.tachyon = { 2: 0, 3: 4, 4: 8 };
    pool.quantum = { 2: 6, 3: 0, 4: 0 };
    const gear = tableGear(maxedContext(MAXED_DELIVERY, false, bestDeliveryStones(pool)));
    expect(gear.stones).toEqual({
      'lunar-stone-4': 12,
      'shell-stone-4': 12,
      'tachyon-stone-3': 4,
      'tachyon-stone-4': 8,
      'quantum-stone-2': 6,
    });
    expect(headerDeliveryStones(gear.stones)).toEqual(bestDeliveryStones(pool));
  });
});
