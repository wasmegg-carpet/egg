import { Artifact, ArtifactSet, artifactOptions, ei, Inventory, InventoryItem, stoneOptions } from 'lib';

import type { ArtifactBonuses } from './contractScore';

// Artifact-derived multipliers on a contributor's egg laying rate and shipping capacity.
export interface ArtifactRateMultipliers {
  layRate: number;
  shippingCapacity: number;
}

// Optimal artifact rate multipliers for the rest of the contract under each equipment scenario.
export interface ArtifactScenarioRates {
  none: ArtifactRateMultipliers;
  deflectorOnly: ArtifactRateMultipliers;
  both: ArtifactRateMultipliers;
}

export function deliveredEggsPerHour(
  baseLayRate: number,
  baseShippingCapacity: number,
  multipliers: ArtifactRateMultipliers
): number {
  return Math.min(baseLayRate * multipliers.layRate, baseShippingCapacity * multipliers.shippingCapacity);
}

interface RateHost {
  lay: number;
  ship: number;
  slots: number;
}

interface RateCandidate extends RateHost {
  count: number;
}

// An artifact host with its family and the effect bonus it provides as an artifact.
interface ArtifactHost extends RateHost {
  afxId: ei.ArtifactSpec.Name;
  delta: number;
}

interface StoneTier {
  delta: number;
  count: number;
}

const MAX_ARTIFACT_SLOTS = 4;
const MAX_STONES_PER_ARTIFACT = 3;
const RARITIES = [
  ei.ArtifactSpec.Rarity.COMMON,
  ei.ArtifactSpec.Rarity.RARE,
  ei.ArtifactSpec.Rarity.EPIC,
  ei.ArtifactSpec.Rarity.LEGENDARY,
];

function stoneProducts(stones: StoneTier[], maxSlots: number): number[] {
  const expanded: number[] = [];
  for (const stone of [...stones].sort((a, b) => b.delta - a.delta)) {
    for (let i = 0; i < stone.count && expanded.length < maxSlots; i++) {
      expanded.push(stone.delta);
    }
  }
  const products = [1];
  for (let i = 0; i < maxSlots; i++) {
    products.push(products[i] * (1 + (expanded[i] ?? 0)));
  }
  return products;
}

interface BestRate {
  multipliers: ArtifactRateMultipliers;
  delivered: number;
}

// Splits a number of stone slots between Tachyon and Quantum stones to maximize delivered eggs.
function balanceStones(
  baseLayRate: number,
  baseShippingCapacity: number,
  tachyonProducts: number[],
  quantumProducts: number[],
  hostLay: number,
  hostShip: number,
  slotCount: number
): BestRate {
  const best: BestRate = {
    multipliers: { layRate: hostLay, shippingCapacity: hostShip },
    delivered: -1,
  };
  for (let k = 0; k <= slotCount; k++) {
    const layRate = hostLay * (tachyonProducts[k] ?? 1);
    const shippingCapacity = hostShip * (quantumProducts[slotCount - k] ?? 1);
    const delivered = Math.min(baseLayRate * layRate, baseShippingCapacity * shippingCapacity);
    if (delivered > best.delivered) {
      best.multipliers = { layRate, shippingCapacity };
      best.delivered = delivered;
    }
  }
  return best;
}

function bestRateFor(
  candidates: RateCandidate[],
  slots: number,
  baseLayRate: number,
  baseShippingCapacity: number,
  tachyonProducts: number[],
  quantumProducts: number[],
  forced: (RateCandidate | null)[]
): ArtifactRateMultipliers | null {
  const forcedCandidates = forced.filter((c): c is RateCandidate => c !== null);
  if (forcedCandidates.length > slots) return null;

  let lay = 1;
  let ship = 1;
  let stoneSlots = 0;
  for (const candidate of forcedCandidates) {
    lay *= 1 + candidate.lay;
    ship *= 1 + candidate.ship;
    stoneSlots += candidate.slots;
  }
  const remainingSlots = slots - forcedCandidates.length;
  const found: { best: BestRate | null } = { best: null };

  const visit = (hostLay: number, hostShip: number, slotCount: number): void => {
    const rate = balanceStones(
      baseLayRate,
      baseShippingCapacity,
      tachyonProducts,
      quantumProducts,
      hostLay,
      hostShip,
      slotCount
    );
    if (!found.best || rate.delivered > found.best.delivered) {
      found.best = rate;
    }
  };

  const walk = (index: number, remaining: number, hostLay: number, hostShip: number, slotCount: number): void => {
    if (index >= candidates.length) {
      visit(hostLay, hostShip, slotCount);
      return;
    }
    const candidate = candidates[index];
    const maxCopies = Math.min(candidate.count, remaining);
    let l = hostLay;
    let s = hostShip;
    let slotsUsed = slotCount;
    for (let k = 0; k <= maxCopies; k++) {
      walk(index + 1, remaining - k, l, s, slotsUsed);
      l *= 1 + candidate.lay;
      s *= 1 + candidate.ship;
      slotsUsed += candidate.slots;
    }
  };

  walk(0, remainingSlots, lay, ship, stoneSlots);
  return found.best ? (found.best as BestRate).multipliers : null;
}

function artifactHost(artifact: Artifact): ArtifactHost {
  const delta = Math.max(0, artifact.effectDelta);
  return {
    afxId: artifact.afxId,
    delta,
    lay: artifact.afxId === ei.ArtifactSpec.Name.QUANTUM_METRONOME ? delta : 0,
    ship: artifact.afxId === ei.ArtifactSpec.Name.INTERSTELLAR_COMPASS ? delta : 0,
    slots: artifact.slots,
  };
}

function itemHost(item: InventoryItem, rarity: ei.ArtifactSpec.Rarity): ArtifactHost {
  const delta = Math.max(0, item.effectDelta(rarity));
  return {
    afxId: item.afxId,
    delta,
    lay: item.afxId === ei.ArtifactSpec.Name.QUANTUM_METRONOME ? delta : 0,
    ship: item.afxId === ei.ArtifactSpec.Name.INTERSTELLAR_COMPASS ? delta : 0,
    slots: item.stoneSlotCount(rarity),
  };
}

function isScenarioArtifact(afxId: ei.ArtifactSpec.Name): boolean {
  return afxId === ei.ArtifactSpec.Name.TACHYON_DEFLECTOR || afxId === ei.ArtifactSpec.Name.SHIP_IN_A_BOTTLE;
}

// Artifact options owned in the inventory, keeping each family's non-dominated (effect, slots) options.
function ownedHosts(inventory: Inventory): ArtifactHost[] {
  const byFamily = new Map<ei.ArtifactSpec.Name, ArtifactHost[]>();
  for (const item of inventory.items) {
    if (!item.isArtifact || isScenarioArtifact(item.afxId)) continue;
    for (const rarity of RARITIES) {
      if (item.haveRarity[rarity] <= 0) continue;
      const host = itemHost(item, rarity);
      if (host.lay === 0 && host.ship === 0 && host.slots === 0) continue;
      const family = byFamily.get(host.afxId) ?? [];
      family.push(host);
      byFamily.set(host.afxId, family);
    }
  }
  return [...byFamily.values()].flatMap(family =>
    family.filter(
      host =>
        !family.some(
          other =>
            other !== host &&
            other.lay >= host.lay &&
            other.ship >= host.ship &&
            other.slots >= host.slots &&
            (other.lay > host.lay || other.ship > host.ship || other.slots > host.slots)
        )
    )
  );
}

// Best owned Deflector or Ship in a Bottle, falling back to an equipped one missing from the inventory.
function bestOwnedScenarioHost(
  inventory: Inventory,
  afxId: ei.ArtifactSpec.Name,
  equipped: ArtifactHost[]
): ArtifactHost | null {
  let best = equipped.find(host => host.afxId === afxId) ?? null;
  for (const item of inventory.items) {
    if (!item.isArtifact || item.afxId !== afxId) continue;
    for (const rarity of RARITIES) {
      if (item.haveRarity[rarity] <= 0) continue;
      const host = itemHost(item, rarity);
      if (!best || host.delta > best.delta || (host.delta === best.delta && host.slots > best.slots)) {
        best = host;
      }
    }
  }
  return best;
}

function stoneTiers(inventory: Inventory): { tachyon: StoneTier[]; quantum: StoneTier[] } {
  const tachyon: StoneTier[] = [];
  const quantum: StoneTier[] = [];
  for (const item of inventory.items) {
    if (!item.isStone) continue;
    const familyId = item.props.family.id;
    if (familyId !== 'tachyon-stone' && familyId !== 'quantum-stone') continue;
    const count = item.haveCommon;
    if (count <= 0) continue;
    const tier = { delta: Math.max(0, item.effectDelta(ei.ArtifactSpec.Rarity.COMMON)), count };
    if (familyId === 'tachyon-stone') tachyon.push(tier);
    else quantum.push(tier);
  }
  return { tachyon, quantum };
}

function combinations<T>(items: T[], count: number): T[][] {
  if (count <= 0) return [[]];
  if (count > items.length) return [];
  const result: T[][] = [];
  const walk = (start: number, chosen: T[]): void => {
    if (chosen.length === count) {
      result.push(chosen);
      return;
    }
    for (let i = start; i <= items.length - (count - chosen.length); i++) {
      walk(i + 1, [...chosen, items[i]]);
    }
  };
  walk(0, []);
  return result;
}

function distinctFamilyCombinations(hosts: ArtifactHost[], count: number): ArtifactHost[][] {
  if (count <= 0) return [[]];
  const result: ArtifactHost[][] = [];
  const walk = (start: number, chosen: ArtifactHost[]): void => {
    if (chosen.length === count) {
      result.push(chosen);
      return;
    }
    for (let i = start; i < hosts.length; i++) {
      if (chosen.some(host => host.afxId === hosts[i].afxId)) continue;
      walk(i + 1, [...chosen, hosts[i]]);
    }
  };
  walk(0, []);
  return result;
}

function bestScenarioRate(
  fixedHosts: ArtifactHost[],
  targets: ArtifactHost[],
  replacements: ArtifactHost[],
  fillCount: number,
  slots: number,
  baseLayRate: number,
  baseShippingCapacity: number,
  tachyonProducts: number[],
  quantumProducts: number[]
): ArtifactRateMultipliers | null {
  const room = slots - targets.length;
  if (room < 0) return null;
  const keepCount = Math.min(fixedHosts.length, room);
  const fixedFamilies = new Set(fixedHosts.map(host => host.afxId));
  const targetFamilies = new Set(targets.map(host => host.afxId));
  const candidates = replacements.filter(host => !fixedFamilies.has(host.afxId) && !targetFamilies.has(host.afxId));
  const fill = Math.min(fillCount, room - keepCount, new Set(candidates.map(host => host.afxId)).size);
  const fillCombos = distinctFamilyCombinations(candidates, fill);

  let best: BestRate | null = null;
  for (const kept of combinations(fixedHosts, keepCount)) {
    for (const filled of fillCombos) {
      let layRate = 1;
      let shippingCapacity = 1;
      let slotCount = 0;
      for (const host of [...kept, ...filled, ...targets]) {
        layRate *= 1 + host.lay;
        shippingCapacity *= 1 + host.ship;
        slotCount += host.slots;
      }
      const rate = balanceStones(
        baseLayRate,
        baseShippingCapacity,
        tachyonProducts,
        quantumProducts,
        layRate,
        shippingCapacity,
        slotCount
      );
      if (!best || rate.delivered > best.delivered) best = rate;
    }
  }
  return best ? best.multipliers : null;
}

/**
 * Artifact multipliers for the rest of the contract under the three equipment scenarios, based on
 * the currently equipped artifacts and the player's inventory. The Deflector and Ship in a Bottle
 * are the best owned copies for the scenario, replacing equipped artifacts to make room; owned
 * artifacts replace the slots they free; and owned Tachyon and Quantum stones are rebalanced across
 * all resulting stone slots to maximize delivered eggs.
 */
export function inventoryScenarioRates(
  equippedArtifacts: ArtifactSet | null,
  inventory: Inventory,
  slots: number,
  baseLayRate: number,
  baseShippingCapacity: number
): ArtifactScenarioRates | null {
  if (!equippedArtifacts || !(baseLayRate > 0) || !(baseShippingCapacity > 0) || slots < 1) return null;
  const equipped = equippedArtifacts.artifacts.slice(0, slots).map(artifactHost);
  if (equipped.length === 0) return null;

  const fixedHosts = equipped.filter(host => !isScenarioArtifact(host.afxId));
  const equippedScenarioCount = equipped.length - fixedHosts.length;
  const deflector = bestOwnedScenarioHost(inventory, ei.ArtifactSpec.Name.TACHYON_DEFLECTOR, equipped);
  const shipInABottle = bestOwnedScenarioHost(inventory, ei.ArtifactSpec.Name.SHIP_IN_A_BOTTLE, equipped);
  const replacements = ownedHosts(inventory);
  const stones = stoneTiers(inventory);
  const maxStoneSlots = slots * MAX_STONES_PER_ARTIFACT;
  const tachyonProducts = stoneProducts(stones.tachyon, maxStoneSlots);
  const quantumProducts = stoneProducts(stones.quantum, maxStoneSlots);

  const rateFor = (targets: ArtifactHost[]): ArtifactRateMultipliers | null =>
    bestScenarioRate(
      fixedHosts,
      targets,
      replacements,
      Math.max(0, equippedScenarioCount - targets.length),
      slots,
      baseLayRate,
      baseShippingCapacity,
      tachyonProducts,
      quantumProducts
    );

  const none = rateFor([]);
  if (!none) return null;
  const deflectorOnly = rateFor(deflector ? [deflector] : []) ?? none;
  const bothTargets = deflector ? (shipInABottle ? [deflector, shipInABottle] : [deflector]) : [];
  const both = rateFor(bothTargets) ?? deflectorOnly;
  return { none, deflectorOnly, both };
}

function assumedArtifactCandidate(afxId: ei.ArtifactSpec.Name, bonus: number): RateCandidate | null {
  if (!(bonus > 0)) return null;
  let slots = 0;
  for (const option of artifactOptions) {
    if (option.afxId !== afxId) continue;
    if (Math.abs(option.effectDelta - bonus) > 1e-6) continue;
    slots = Math.max(slots, option.slots);
  }
  return { lay: 0, ship: 0, slots, count: 1 };
}

function perfectStones(familyId: string): StoneTier[] {
  let delta = 0;
  for (const option of stoneOptions) {
    if (option.familyId !== familyId) continue;
    delta = Math.max(delta, option.effectDelta);
  }
  return delta > 0 ? [{ delta, count: MAX_ARTIFACT_SLOTS * MAX_STONES_PER_ARTIFACT }] : [];
}

/**
 * Assumed artifact multipliers for the three equipment scenarios without inventory information:
 * the contributor's currently equipped artifacts are rearranged around the assumed Deflector and
 * Ship in a Bottle bonuses, and all stone slots are assumed to hold the best possible stones.
 */
export function assumedScenarioRates(
  equippedArtifacts: ArtifactSet | null,
  baseLayRate: number,
  baseShippingCapacity: number,
  bonuses: ArtifactBonuses
): ArtifactScenarioRates | null {
  if (!equippedArtifacts || !(baseLayRate > 0) || !(baseShippingCapacity > 0)) return null;
  const slots = equippedArtifacts.artifacts.length;
  if (slots < 1) return null;

  const candidates: RateCandidate[] = [];
  for (const artifact of equippedArtifacts.artifacts) {
    if (
      artifact.afxId === ei.ArtifactSpec.Name.TACHYON_DEFLECTOR ||
      artifact.afxId === ei.ArtifactSpec.Name.SHIP_IN_A_BOTTLE
    ) {
      continue;
    }
    candidates.push({
      lay: artifact.afxId === ei.ArtifactSpec.Name.QUANTUM_METRONOME ? Math.max(0, artifact.effectDelta) : 0,
      ship: artifact.afxId === ei.ArtifactSpec.Name.INTERSTELLAR_COMPASS ? Math.max(0, artifact.effectDelta) : 0,
      slots: artifact.slots,
      count: 1,
    });
  }

  const deflector = assumedArtifactCandidate(ei.ArtifactSpec.Name.TACHYON_DEFLECTOR, bonuses.deflector);
  const shipInABottle = assumedArtifactCandidate(ei.ArtifactSpec.Name.SHIP_IN_A_BOTTLE, bonuses.shipInABottle);
  const maxStoneSlots = slots * MAX_STONES_PER_ARTIFACT;
  const tachyonProducts = stoneProducts(perfectStones('tachyon-stone'), maxStoneSlots);
  const quantumProducts = stoneProducts(perfectStones('quantum-stone'), maxStoneSlots);

  const none = bestRateFor(candidates, slots, baseLayRate, baseShippingCapacity, tachyonProducts, quantumProducts, []);
  if (!none) return null;
  const deflectorOnly =
    bestRateFor(candidates, slots, baseLayRate, baseShippingCapacity, tachyonProducts, quantumProducts, [deflector]) ??
    none;
  const both =
    bestRateFor(candidates, slots, baseLayRate, baseShippingCapacity, tachyonProducts, quantumProducts, [
      deflector,
      shipInABottle,
    ]) ??
    deflectorOnly ??
    none;

  return { none, deflectorOnly, both };
}
