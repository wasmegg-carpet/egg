/**
 * The delivery stones a table is simulated with. Only tachyon (laying rate) and quantum (shipping)
 * stones feed the delivery set (auto/loadout/resolve.ts `deliverySearchFromInputs`); lunar and shell
 * feed the earnings set, which Chain Finder already reads a table lower for (earningsShift.ts), so
 * tables always keep those perfect.
 *
 * Perfect is 12 T4 of each: the delivery set is four 3-slot artifacts, 12 stone slots. The Table
 * Builder can build on a save's own best 12 of each instead; the header's `stones` records which
 * (buildTable/header.ts `tableGear`). A header without `stones` predates the field: its tables were
 * all built on perfect stones.
 */
import { STONE_TIERS, stoneId, type StonePool, type StoneTier } from '@/auto/loadout';

export const DELIVERY_STONE_FAMILIES = ['tachyon', 'quantum'] as const;
export type DeliveryStoneFamily = (typeof DELIVERY_STONE_FAMILIES)[number];

/** Tachyon and quantum counts by tier, as a stone pool holds them. */
export type DeliveryStones = Record<DeliveryStoneFamily, Record<StoneTier, number>>;

/** Stones of one family that fill every stone slot of four 3-slot artifacts. */
export const STONES_PER_FAMILY = 12;

/** 12 T4 tachyon and 12 T4 quantum. */
export function perfectDeliveryStones(): DeliveryStones {
  return { tachyon: { 2: 0, 3: 0, 4: STONES_PER_FAMILY }, quantum: { 2: 0, 3: 0, 4: STONES_PER_FAMILY } };
}

/** A pool's best `STONES_PER_FAMILY` tachyon and quantum stones, highest tier first. */
export function bestDeliveryStones(pool: Pick<StonePool, DeliveryStoneFamily>): DeliveryStones {
  const out = { tachyon: { 2: 0, 3: 0, 4: 0 }, quantum: { 2: 0, 3: 0, 4: 0 } } as DeliveryStones;
  for (const family of DELIVERY_STONE_FAMILIES) {
    let left = STONES_PER_FAMILY;
    for (const tier of [...STONE_TIERS].reverse()) {
      const take = Math.min(left, Math.max(0, Math.floor(pool[family][tier] || 0)));
      out[family][tier] = take;
      left -= take;
    }
  }
  return out;
}

export function sameDeliveryStones(a: DeliveryStones, b: DeliveryStones): boolean {
  return DELIVERY_STONE_FAMILIES.every(f => STONE_TIERS.every(t => (a[f][t] || 0) === (b[f][t] || 0)));
}

export function isPerfectDeliveryStones(s: DeliveryStones): boolean {
  return sameDeliveryStones(s, perfectDeliveryStones());
}

/** For caches and file names: '' for perfect, else e.g. `t4x9t3x3-q4x12`. */
export function deliveryStonesKey(s: DeliveryStones | undefined): string {
  if (!s || isPerfectDeliveryStones(s)) return '';
  return DELIVERY_STONE_FAMILIES.map(
    f =>
      f[0] +
      [...STONE_TIERS]
        .reverse()
        .filter(t => s[f][t] > 0)
        .map(t => `${t}x${s[f][t]}`)
        .join('t')
  ).join('-');
}

/**
 * The delivery stones a table header's `stones` records (`{ 'tachyon-stone-4': 12, ... }`). Missing or
 * unreadable: perfect, as every table was built before the field.
 */
export function headerDeliveryStones(stones: unknown): DeliveryStones {
  if (!stones || typeof stones !== 'object') return perfectDeliveryStones();
  const rec = stones as Record<string, unknown>;
  const out = { tachyon: { 2: 0, 3: 0, 4: 0 }, quantum: { 2: 0, 3: 0, 4: 0 } } as DeliveryStones;
  for (const f of DELIVERY_STONE_FAMILIES)
    for (const t of STONE_TIERS) {
      const n = Number(rec[stoneId(f, t)] ?? 0);
      out[f][t] = Number.isFinite(n) ? n : 0;
    }
  return out;
}

/** e.g. `9 T4 + 3 T3` for one family, `none` when empty. */
export function familyStonesText(s: DeliveryStones, family: DeliveryStoneFamily): string {
  const parts = [...STONE_TIERS]
    .reverse()
    .filter(t => s[family][t] > 0)
    .map(t => `${s[family][t]} T${t}`);
  return parts.length ? parts.join(' + ') : 'none';
}
