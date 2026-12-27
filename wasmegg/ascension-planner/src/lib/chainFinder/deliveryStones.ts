/**
 * A save's tachyon and quantum stones against the ones a table was built on (buildTable/stones.ts).
 * Chain Finder doesn't correct for a difference: it says so, with the delivery rate each set of stones
 * gives the table's delivery artifacts at the research its builds wait with (the header's `k3`), on
 * the table's maxed epic research and colleggtibles, so only the stones differ.
 */
import { calculateArtifactModifiers } from '@/lib/artifacts';
import type { EquippedArtifact } from '@/lib/artifacts/types';
import { getOptimalELRSetFromSource } from 'lib/planners/artifacts/virtue';
import { computeRealisticELR } from 'lib/planners/calculations/realisticELR';
import { deliverySearchFromInputs, type StonePool } from '@/auto/loadout';
import { maxedContext, maxedLoadoutInputs } from '@/buildTable/maxedAccount';
import {
  bestDeliveryStones,
  headerDeliveryStones,
  isPerfectDeliveryStones,
  sameDeliveryStones,
  type DeliveryStones,
} from '@/buildTable/stones';
import type { TableHeader } from './table';

export interface StoneComparison {
  /** The save's best 12 tachyon and quantum, and the table's. */
  mine: DeliveryStones;
  table: DeliveryStones;
  /** Peak delivery rate (eggs/s) with each, at the table's waiting research; null when the header
   *  lacks its delivery set or research. */
  mineRate: number | null;
  tableRate: number | null;
}

/**
 * The delivery rate `stones` give a table's delivery artifacts at research `research`, its stones
 * placed as the simulator places them (C3/H1's search, forced to these artifacts).
 */
export function deliveryRateWith(
  stones: DeliveryStones,
  deliveryIds: string[],
  research: Record<string, number>
): number {
  const context = maxedContext(deliveryIds, false, stones);
  const search = deliverySearchFromInputs(maxedLoadoutInputs(deliveryIds, stones));
  const set = getOptimalELRSetFromSource(search, {
    commonResearch: research,
    epicResearchLevels: context.epicResearchLevels,
    colleggtibleModifiers: context.colleggtibleModifiers,
    assumeMaxHabsVehicles: true,
  });
  return computeRealisticELR(
    research,
    calculateArtifactModifiers(set as EquippedArtifact[]),
    context.epicResearchLevels,
    context.colleggtibleModifiers
  ).effectiveRate;
}

/** The save's stones (`pool`, its whole pool) against `header`'s, or null when they're the same. */
export function compareDeliveryStones(
  pool: Pick<StonePool, 'tachyon' | 'quantum'>,
  header: Pick<TableHeader, 'stones' | 'delivery' | 'k3'>
): StoneComparison | null {
  const mine = bestDeliveryStones(pool);
  const table = headerDeliveryStones(header.stones);
  if (sameDeliveryStones(mine, table)) return null;
  const ids = Array.isArray(header.delivery) ? header.delivery.map(String) : null;
  const research = header.k3?.research;
  let mineRate: number | null = null;
  let tableRate: number | null = null;
  if (ids?.length && research) {
    try {
      mineRate = deliveryRateWith(mine, ids, research);
      tableRate = deliveryRateWith(table, ids, research);
    } catch (err) {
      console.error('Chain Finder: could not compare delivery rates', err);
      mineRate = tableRate = null;
    }
  }
  return { mine, table, mineRate, tableRate };
}

/** A store table should only have perfect stones; an account's own gear table is built on its own. */
export function storeTableImperfect(header: Pick<TableHeader, 'stones' | 'gear'>): boolean {
  return !header.gear && !isPerfectDeliveryStones(headerDeliveryStones(header.stones));
}
