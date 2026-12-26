// Contract farm model: steps an empty contract farm forward in time, buying the cheapest affordable
// common research / hab upgrade, until all 56 common researches are maxed or time runs out.
//
// Constants come from lib/researches.json and lib/farm/hab_space.ts. Account values come from the
// player's backup. Checked against in-game readings (earning bonus, research prices, offline fill).

// ---------------------------------------------------------------------------
// Research data
// ---------------------------------------------------------------------------
export interface Research {
  id: string;
  name: string;
  categories: string[];
  effectType: string;
  levels: number;
  perLevel: number;
  compound: string; // 'additive' | 'multiplicative'
  prices: number[];
}

interface RawResearch {
  id: string;
  name: string;
  type: string;
  categories: string;
  effect_type: string;
  levels: number;
  per_level: number;
  levels_compound: string;
  prices: number[];
}

export function parseCommonResearches(raw: unknown): Research[] {
  return (raw as RawResearch[])
    .filter(r => r.type === 'common')
    .map(r => ({
      id: r.id,
      name: r.name,
      categories: r.categories.split(','),
      effectType: r.effect_type,
      levels: r.levels,
      perLevel: r.per_level,
      compound: r.levels_compound,
      prices: r.prices,
    }));
}

// ---------------------------------------------------------------------------
// Habs: [name, base space, cost of the 1st..4th owned of that hab]
// ---------------------------------------------------------------------------
export const HABS: [string, number, number[]][] = [
  ['Coop', 250, [0, 29.12, 56.37, 96.56]],
  ['Shack', 500, [467, 803, 1256, 1861]],
  ['Super Shack', 1000, [12267, 23531, 40899, 66811]],
  ['Short House', 2000, [340829, 733773, 1.41885e6, 2.5512e6]],
  ['The Standard', 5000, [2.144e7, 6.81302e7, 1.78166e8, 4.08981e8]],
  ['Long House', 10000, [2.321e9, 5.957e9, 1.3347e10, 2.7195e10]],
  ['Double Decker', 20000, [1.48267e11, 3.92331e11, 9.00472e11, 1.867e12]],
  ['Warehouse', 50000, [1.7795e13, 6.6091e13, 1.94147e14, 4.85869e14]],
  ['Center', 100000, [3.24e15, 8.752e15, 2.0397e16, 4.2893e16]],
  ['Bunker', 200000, [2.50213e17, 6.7664e17, 1.578e18, 3.32e18]],
  ['Eggkea', 500000, [3.2568e19, 1.22013e20, 3.60275e20, 9.04176e20]],
  ['HAB 1000', 1e6, [6.045e21, 1.6323e22, 3.7997e22, 7.9803e22]],
  ['Hangar', 2e6, [4.63301e23, 1.249e24, 2.904e24, 6.096e24]],
  ['Tower', 5e6, [5.9264e25, 2.20221e26, 6.39288e26, 1.577e27]],
  ['HAB 10,000', 1e7, [1.2467e28, 3.7869e28, 9.5965e28, 2.14605e29]],
  ['Eggtopia', 2.5e7, [2.931e30, 1.2853e31, 4.1933e31, 1.12893e32]],
  ['Monolith', 5e7, [2.8e33, 1.5619e34, 5.9243e34, 1.75352e35]],
  ['Planet Portal', 1e8, [8.573e36, 5.8683e37, 2.38757e38, 7.18323e38]],
  ['Chicken Universe', 6e8, [3.21637e41, 3.589e42, 1.9424e43, 7.1237e43]],
];

const BASE_LAY_RATE = 1 / 30; // eggs per chicken per second
const BASE_MAX_RCB = 5;
// Measured from two real in-game research prices (extra -5% x2 on top of cube and Lab Upgrade).
export const RESEARCH_COST_EXTRA = 0.9025;

// ---------------------------------------------------------------------------
// Account and scenario
// ---------------------------------------------------------------------------
export interface Account {
  soulEggs: number;
  prophecyEggs: number;
  soulFood: number; // epic research 'soul_eggs' level
  prophecyBonus: number; // epic research 'prophecy_bonus' level
  epicIhr: number; // epic_internal_incubators
  epicLaying: number; // epic_egg_laying
  epicRcb: number; // epic_multiplier
  labUpgrade: number; // cheaper_research
  eggsOfTruth: number;
  artSoulBonus: number; // added to the soul egg bonus fraction
  artProphBonus: number; // added to the prophecy egg bonus fraction
}

/** Earning bonus as a percentage (1,533.7o means the game shows 1.534N%). */
export function earningBonusPercent(a: Account): number {
  const soulB = 0.1 + 0.01 * a.soulFood + a.artSoulBonus;
  const prophB = 0.05 + 0.01 * a.prophecyBonus + a.artProphBonus;
  return a.soulEggs * soulB * (1 + prophB) ** a.prophecyEggs * 1.01 ** a.eggsOfTruth * 100;
}

export interface Scenario {
  eggValue: number; // base value of the contract egg
  durationS: number; // contract length
  maxHab: number; // population cap
  discount: number; // cube / contract research discount fraction
  artEggValue: number; // artifact egg value multiplier of the earning set
  prisms: number; // summed tachyon prism IHR multiplier
  coopLaying: number;
  coopEarnings: number;
  videoDoubler: number;
  ebPercent: number; // earning bonus as a percentage
}

export const DEFAULT_MAX_HAB = 1.419e10;

/**
 * Population cap of a farm with four Chicken Universe habs, every hab space research maxed and the
 * given Ornate Gusset multiplier. Other hab space effects (for example colleggtibles) are not known
 * from the save, so players can override the result.
 */
export function maxHabSpace(researches: Research[], gussetMultiplier: number): number {
  const universe = HABS[HABS.length - 1][1];
  let research = 1;
  for (const r of researches) {
    if (!r.categories.includes('hab_capacity')) continue;
    research *= r.compound === 'multiplicative' ? r.perLevel ** r.levels : 1 + r.perLevel * r.levels;
  }
  return 4 * universe * research * gussetMultiplier;
}

// ---------------------------------------------------------------------------
// Farm simulation
// ---------------------------------------------------------------------------
const IHR_CAT = 'internal_hatchery_rate';

class Farm {
  levels: number[];
  slots = [0, 0, 0, 0];
  pop = 1000;
  cash = 0;
  private catMultCache = new Map<string, number>();
  private catAddCache = new Map<string, number>();
  private byCategory = new Map<string, number[]>();

  constructor(
    public researches: Research[],
    public acc: Account,
    public sc: Scenario
  ) {
    this.levels = researches.map(() => 0);
    researches.forEach((r, i) => {
      for (const c of r.categories) {
        if (!this.byCategory.has(c)) this.byCategory.set(c, []);
        this.byCategory.get(c)!.push(i);
      }
    });
  }

  invalidate() {
    this.catMultCache.clear();
    this.catAddCache.clear();
  }

  private factor(i: number): number {
    const r = this.researches[i];
    const l = this.levels[i];
    return r.compound === 'multiplicative' ? r.perLevel ** l : 1 + r.perLevel * l;
  }

  catMult(cat: string): number {
    let v = this.catMultCache.get(cat);
    if (v === undefined) {
      v = 1;
      for (const i of this.byCategory.get(cat) ?? []) v *= this.factor(i);
      this.catMultCache.set(cat, v);
    }
    return v;
  }

  catAdd(cat: string): number {
    let v = this.catAddCache.get(cat);
    if (v === undefined) {
      v = 0;
      for (const i of this.byCategory.get(cat) ?? []) v += this.researches[i].perLevel * this.levels[i];
      this.catAddCache.set(cat, v);
    }
    return v;
  }

  habCap(): number {
    let space = 0;
    for (const t of this.slots) space += HABS[t][1];
    return Math.min(space * this.catMult('hab_capacity'), this.sc.maxHab);
  }

  ihrPerSec(): number {
    const base = this.catAdd(IHR_CAT); // chickens per hab per minute
    const active = base * (1 + 0.05 * this.acc.epicIhr);
    return (active * this.sc.prisms * 1.01 ** this.acc.eggsOfTruth * 4) / 60;
  }

  incomePerSec(): number {
    const lay =
      this.pop *
      BASE_LAY_RATE *
      this.catMult('egg_laying_rate') *
      (1 + 0.05 * this.acc.epicLaying) *
      this.sc.coopLaying;
    const perEgg = this.sc.eggValue * this.catMult('egg_value') * this.sc.artEggValue;
    const rcb = BASE_MAX_RCB + this.catAdd('running_chicken_bonus') + 2 * this.acc.epicRcb;
    return lay * perEgg * (this.sc.ebPercent / 100) * rcb * this.sc.coopEarnings * this.sc.videoDoubler;
  }

  /** Cheapest unfinished research: [index, cost] or null. */
  cheapestResearch(): [number, number] | null {
    let best: [number, number] | null = null;
    const mult = (1 - this.sc.discount) * (1 - 0.05 * this.acc.labUpgrade) * RESEARCH_COST_EXTRA;
    for (let i = 0; i < this.researches.length; i++) {
      const l = this.levels[i];
      if (l >= this.researches[i].levels) continue;
      const c = this.researches[i].prices[l] * mult;
      if (best === null || c < best[1]) best = [i, c];
    }
    return best;
  }

  /** Cheapest hab upgrade that still raises the cap: [slot, cost] or null. */
  cheapestHab(): [number, number] | null {
    if (this.habCap() >= this.sc.maxHab) return null;
    let best: [number, number] | null = null;
    for (let si = 0; si < this.slots.length; si++) {
      const t = this.slots[si];
      if (t + 1 >= HABS.length) continue;
      const nt = t + 1;
      const owned = this.slots.filter(x => x === nt).length;
      const cost = HABS[nt][2][Math.min(owned, 3)];
      if (best === null || cost < best[1]) best = [si, cost];
    }
    return best;
  }

  allMaxed(): boolean {
    return this.researches.every((r, i) => this.levels[i] >= r.levels);
  }
}

/** Seconds until every common research is maxed, or null if it does not happen in the duration. */
export function timeToMax(researches: Research[], acc: Account, sc: Scenario): number | null {
  const f = new Farm(researches, acc, sc);
  let t = 0;
  for (let iter = 0; t <= sc.durationS && iter < 2_000_000; iter++) {
    // Buy everything currently affordable, cheapest first.
    for (;;) {
      const cr = f.cheapestResearch();
      const ch = f.cheapestHab();
      if (!cr && !ch) break;
      const buyResearch = cr !== null && (ch === null || cr[1] <= ch[1]);
      const cost = buyResearch ? cr![1] : ch![1];
      if (cost > f.cash) break;
      f.cash -= cost;
      if (buyResearch) f.levels[cr![0]]++;
      else f.slots[ch![0]]++;
      f.invalidate();
    }
    if (f.allMaxed()) return t;
    const inc = f.incomePerSec();
    const cr = f.cheapestResearch();
    const ch = f.cheapestHab();
    const target = Math.min(cr ? cr[1] : Infinity, ch ? ch[1] : Infinity);
    const need = Math.max(target - f.cash, 0);
    const dtAfford = inc > 0 ? need / inc : Infinity;
    const ihr = f.ihrPerSec();
    const capNow = f.habCap();
    const dtPop = ihr > 0 && f.pop < capNow ? (capNow - f.pop) / ihr : Infinity;
    let dt = Math.min(dtAfford, dtPop, 3600);
    if (!isFinite(dt) || dt <= 0) dt = 1;
    dt = Math.max(dt, 1e-3);
    f.cash += inc * dt;
    if (f.pop < capNow && ihr > 0) f.pop = Math.min(capNow, f.pop + ihr * dt);
    t += dt;
  }
  return null;
}
