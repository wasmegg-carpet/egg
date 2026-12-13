// Ladder solver and prestige / EoP planner built on the contract farm model.

import { Account, DEFAULT_MAX_HAB, Research, Scenario, earningBonusPercent, timeToMax } from './model';

export const LADDER: [string, number][] = [
  ['Edible', 0.25],
  ['Superfood', 1.25],
  ['Medical', 6.25],
  ['Rocket Fuel', 30],
  ['Super Material', 150],
  ['Fusion', 700],
  ['Quantum', 3000],
  ['CRISPR', 12500],
  ['Tachyon', 50000],
  ['Graviton', 175000],
  ['Dilithium', 525000],
  ['Prodigy', 1.5e6],
  ['Terraform', 1e7],
  ['Antimatter', 1e9],
  ['Dark Matter', 1e11],
  ['AI', 1e12],
  ['Nebula', 1.5e13],
  ['Universe', 1e14],
];

export interface SolveConfig {
  durationDays: number; // contract length available for maxing research
  discount: number; // 0.53 weekday cube, 0.859 Saturday 70%-off stack
  prisms: number; // summed tachyon prism multiplier
  artEggValue: number;
  maxHab: number;
  coopLaying: number;
  coopEarnings: number;
}

export function defaultConfig(overrides: Partial<SolveConfig> = {}): SolveConfig {
  return {
    durationDays: 3,
    discount: 0.53,
    prisms: 40,
    artEggValue: 1,
    maxHab: DEFAULT_MAX_HAB,
    coopLaying: 1,
    coopEarnings: 1,
    ...overrides,
  };
}

function scenario(eggValue: number, ebPercent: number, cfg: SolveConfig): Scenario {
  return {
    eggValue,
    durationS: cfg.durationDays * 86400,
    maxHab: cfg.maxHab,
    discount: cfg.discount,
    artEggValue: cfg.artEggValue,
    prisms: cfg.prisms,
    coopLaying: cfg.coopLaying,
    coopEarnings: cfg.coopEarnings,
    videoDoubler: 1,
    ebPercent,
  };
}

export function clearTime(
  researches: Research[],
  acc: Account,
  eggValue: number,
  ebPercent: number,
  cfg: SolveConfig
): number | null {
  return timeToMax(researches, acc, scenario(eggValue, ebPercent, cfg));
}

/** Smallest EB% that maxes every common research within `targetS` seconds (log-space bisection). */
export function ebForTime(
  researches: Research[],
  acc: Account,
  eggValue: number,
  targetS: number,
  cfg: SolveConfig,
  tolerance = 1.003
): number {
  let lo = 1e24;
  let hi = 1e48;
  const within = (eb: number) => {
    const t = clearTime(researches, acc, eggValue, eb, {
      ...cfg,
      durationDays: Math.max(cfg.durationDays, targetS / 86400),
    });
    return t !== null && t <= targetS;
  };
  if (!within(hi)) return Infinity;
  while (hi / lo > tolerance) {
    const mid = Math.sqrt(lo * hi);
    if (within(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

export interface LadderRow {
  name: string;
  value: number;
  minEb: number; // EB needed to max everything within the contract length
  clears: boolean;
  timeSolo: number | null;
  timeCoop: number | null;
}

export function ladderRow(
  researches: Research[],
  acc: Account,
  name: string,
  value: number,
  ebPercent: number,
  cfg: SolveConfig,
  coop: { laying: number; earnings: number }
): LadderRow {
  const minEb = ebForTime(researches, acc, value, cfg.durationDays * 86400, cfg, 1.01);
  const timeSolo = clearTime(researches, acc, value, ebPercent, cfg);
  const timeCoop = clearTime(researches, acc, value, ebPercent, {
    ...cfg,
    coopLaying: coop.laying,
    coopEarnings: coop.earnings,
  });
  return { name, value, minEb, clears: ebPercent >= minEb, timeSolo, timeCoop };
}

// ---------------------------------------------------------------------------
// Prestige / EoP planner
// ---------------------------------------------------------------------------
/** Exponent of the soul egg gain of a prestige in terms of earnings (gain ~ earnings^0.21). */
export const GAIN_EXPONENT = 0.21;

export interface PlannerInputs {
  soulEggs: number;
  ebPercent: number; // current EB
  perEopMultiplier: number; // EB multiplier of one more Egg of Prophecy
  gainPerStack: number; // soul eggs gained by one prestige stack at the current EB
  eopRemaining: number; // Eggs of Prophecy you can still earn
  eopPerWeek: number;
}

/** Number of stacks needed to multiply EB by k when `eop` extra EoP are already in hand. */
export function stacksNeeded(p: PlannerInputs, k: number, eop: number): number {
  const x = k / p.perEopMultiplier ** eop;
  if (x <= 1) return 0;
  const c = p.gainPerStack / p.soulEggs;
  const b = GAIN_EXPONENT;
  return Math.ceil((x ** (1 - b) - 1) / ((1 - b) * c * p.perEopMultiplier ** (b * eop)));
}

/** Days to reach `targetEb`, doing `stacksPerDay` stacks daily and earning EoP weekly up to the cap. */
export function daysToTarget(p: PlannerInputs, targetEb: number, stacksPerDay: number): number | null {
  let se = p.soulEggs;
  let eop = 0;
  for (let d = 1; d <= 3650; d++) {
    const eb = p.ebPercent * (se / p.soulEggs) * p.perEopMultiplier ** eop;
    se += stacksPerDay * p.gainPerStack * (eb / p.ebPercent) ** GAIN_EXPONENT;
    if (d % 7 === 0) eop = Math.min(p.eopRemaining, eop + p.eopPerWeek);
    if (p.ebPercent * (se / p.soulEggs) * p.perEopMultiplier ** eop >= targetEb) return d;
  }
  return null;
}

export interface PlanRow {
  name: string;
  value: number;
  needEb: number;
  k: number; // multiple of the current EB that is needed
  done: boolean;
  eopOnly: number | null; // whole EoP, or null when more than remaining
  eopOnlyExact: number;
  stacksOnly: number;
  mixedEop: number;
  mixedStacks: number;
  days: (number | null)[]; // for 1/2/3 stacks per day
}

export function planRow(p: PlannerInputs, name: string, value: number, needEb: number): PlanRow {
  const k = needEb / p.ebPercent;
  const done = k <= 1;
  const eopExact = done ? 0 : Math.log(k) / Math.log(p.perEopMultiplier);
  const eopCeil = Math.ceil(eopExact - 1e-9);
  const mixedEop = Math.min(Math.floor(eopExact + 1e-9), p.eopRemaining);
  return {
    name,
    value,
    needEb,
    k,
    done,
    eopOnly: done ? 0 : eopCeil <= p.eopRemaining ? eopCeil : null,
    eopOnlyExact: eopExact,
    stacksOnly: done ? 0 : stacksNeeded(p, k, 0),
    mixedEop: done ? 0 : mixedEop,
    mixedStacks: done ? 0 : stacksNeeded(p, k, mixedEop),
    days: done ? [0, 0, 0] : [1, 2, 3].map(r => daysToTarget(p, needEb, r)),
  };
}

export { earningBonusPercent };
