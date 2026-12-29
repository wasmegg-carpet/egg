import { ArtifactSet, ei, newItem } from 'lib';

import { ArtifactScenarioRates, assumedScenarioRates, deliveredEggsPerHour } from './artifactRates';

const SECONDS_PER_DAY = 86400;

// Grade factor G.
const GRADE_FACTORS: Record<number, number> = {
  [ei.Contract.PlayerGrade.GRADE_C]: 1,
  [ei.Contract.PlayerGrade.GRADE_B]: 2,
  [ei.Contract.PlayerGrade.GRADE_A]: 3.5,
  [ei.Contract.PlayerGrade.GRADE_AA]: 5,
  [ei.Contract.PlayerGrade.GRADE_AAA]: 7,
};

export function isModernGrade(grade: number): boolean {
  return grade >= ei.Contract.PlayerGrade.GRADE_AA;
}

// Contribution factor C, where r is the player's deliveries divided by their fair share.
export function contributionFactor(ratio: number): number {
  if (ratio <= 2.5) {
    return 1 + 3 * Math.pow(Math.max(ratio, 0), 0.15);
  }
  return 1 + 3.386486 + 0.02221 * Math.min(ratio, 12.5);
}

// Instantaneous artifact credit rate b from the Deflector bonus d and Ship in a Bottle bonus s.
export function artifactCreditRate(grade: number, eggLayingRate: number, earnings: number): number {
  const deflector = Math.max(0, eggLayingRate - 1);
  const shipInABottle = Math.max(0, earnings - 1);
  if (isModernGrade(grade)) {
    return 12.5 * Math.min(deflector, 0.12) + 0.75 * Math.min(shipInABottle, 0.5);
  }
  return 7.5 * deflector + 0.75 * shipInABottle;
}

// Bonus fractions from a Tachyon Deflector (d) and a Ship in a Bottle (s), e.g. 12% -> 0.12.
export interface ArtifactBonuses {
  deflector: number;
  shipInABottle: number;
}

export interface ArtifactCreditRange {
  min: number;
  max: number;
}

export function artifactBonusesFromSet(artifacts: ArtifactSet | null | undefined): ArtifactBonuses | null {
  if (!artifacts) return null;
  let deflector = 0;
  let shipInABottle = 0;
  for (const artifact of artifacts.artifacts) {
    if (artifact.afxId === ei.ArtifactSpec.Name.TACHYON_DEFLECTOR) {
      deflector += Math.max(0, artifact.effectDelta);
    } else if (artifact.afxId === ei.ArtifactSpec.Name.SHIP_IN_A_BOTTLE) {
      shipInABottle += Math.max(0, artifact.effectDelta);
    }
  }
  return { deflector, shipInABottle };
}

function hasEquippedArtifact(artifacts: ArtifactSet | null | undefined, afxId: ei.ArtifactSpec.Name): boolean {
  return !!artifacts?.artifacts.some(artifact => artifact.afxId === afxId);
}

function hasDeflectorEquipped(artifacts: ArtifactSet | null | undefined): boolean {
  return hasEquippedArtifact(artifacts, ei.ArtifactSpec.Name.TACHYON_DEFLECTOR);
}

// The both-equipped scenario only applies when a Deflector and a Ship in a Bottle are currently equipped.
function hasDeflectorAndShipEquipped(artifacts: ArtifactSet | null | undefined): boolean {
  return hasDeflectorEquipped(artifacts) && hasEquippedArtifact(artifacts, ei.ArtifactSpec.Name.SHIP_IN_A_BOTTLE);
}

// Best Deflector and Ship in a Bottle bonuses among the artifacts in the player's inventory.
export function artifactBonusesFromInventoryDb(
  artifactsDb: ei.IArtifactsDB | null | undefined
): ArtifactBonuses | null {
  const inventory = artifactsDb?.inventoryItems;
  if (!inventory) return null;
  let deflector = 0;
  let shipInABottle = 0;
  for (const item of inventory) {
    const spec = item.artifact?.spec;
    if (spec?.name == null || spec.level == null || spec.rarity == null) continue;
    if (spec.name !== ei.ArtifactSpec.Name.TACHYON_DEFLECTOR && spec.name !== ei.ArtifactSpec.Name.SHIP_IN_A_BOTTLE) {
      continue;
    }
    const delta = Math.max(0, newItem(spec).effectDelta);
    if (spec.name === ei.ArtifactSpec.Name.TACHYON_DEFLECTOR) {
      deflector = Math.max(deflector, delta);
    } else {
      shipInABottle = Math.max(shipInABottle, delta);
    }
  }
  return { deflector, shipInABottle };
}

export function artifactBonusesFromBackup(backup: ei.IBackup): ArtifactBonuses | null {
  return artifactBonusesFromInventoryDb(backup.artifactsDb);
}

function mergeArtifactBonuses(...sources: (ArtifactBonuses | null | undefined)[]): ArtifactBonuses | null {
  let found = false;
  let deflector = 0;
  let shipInABottle = 0;
  for (const source of sources) {
    if (!source) continue;
    found = true;
    deflector = Math.max(deflector, source.deflector);
    shipInABottle = Math.max(shipInABottle, source.shipInABottle);
  }
  return found ? { deflector, shipInABottle } : null;
}

interface BuffHistoryCredit {
  // Integral of the artifact credit rate b from contract start through the known window.
  credit: number;
  // Best bonuses seen in the history.
  bonuses: ArtifactBonuses;
}

function buffHistoryCredit(
  grade: number,
  history: readonly ei.ICoopBuffState[],
  elapsedSeconds: number,
  knownEnd: number,
  observedAt: number
): BuffHistoryCredit | null {
  let end = knownEnd;
  let total = 0;
  let hasSegment = false;
  let deflector = 0;
  let shipInABottle = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const state = history[i];
    const eggLayingRate = state.eggLayingRate ?? 1;
    const earnings = state.earnings ?? 1;
    deflector = Math.max(deflector, eggLayingRate - 1);
    shipInABottle = Math.max(shipInABottle, earnings - 1);
    const stamp = state.serverTimestamp;
    const age = stamp != null && stamp > 1e9 ? Math.max(0, observedAt - stamp) : stamp;
    if (age == null || !Number.isFinite(age) || age < 0) return null;
    const start = Math.max(elapsedSeconds - age, 0);
    if (start > end) {
      // A buff change after the end of the known window (e.g. gear changed after completion).
      if (hasSegment) return null;
      continue;
    }
    total += (end - start) * artifactCreditRate(grade, eggLayingRate, earnings);
    end = start;
    hasSegment = true;
    if (end === 0 || i === 0) {
      return { credit: total, bonuses: { deflector, shipInABottle } };
    }
  }
  return null;
}

// Maximum artifact credit B for a grade: T4 legendary Deflector (+20%) and Ship in a Bottle (+100%),
// capped at 10.
export function maxArtifactCredit(grade: number): number {
  return Math.min(10, 5 * artifactCreditRate(grade, 1.2, 2));
}

export interface ArtifactCreditRangeInputs {
  grade: number;
  history?: readonly ei.ICoopBuffState[] | null;
  equippedArtifacts?: ArtifactSet | null;
  // Best bonuses available for the rest of the contract, e.g. from the player's inventory.
  bestArtifacts?: ArtifactBonuses | null;
  elapsedSeconds: number;
  durationSeconds: number;
  observedAt: number;
}

export type ArtifactScenarioKey = 'none' | 'deflectorOnly' | 'both';

export interface ArtifactScenarioCredits {
  none: number;
  deflectorOnly: number;
  both: number;
}

export interface ArtifactCreditScenarios {
  credits: ArtifactScenarioCredits;
  best: ArtifactBonuses;
}

/**
 * Artifact credit B for the contract under each equipment scenario for the rest of the contract:
 * no Deflector or Ship in a Bottle, Deflector only, and both at the best available bonuses. The
 * elapsed part is integrated from the buff history, which is ordered oldest to newest and records
 * the bonuses from the player's equipped artifacts. Without buff history, the equipped artifacts
 * stand in for the elapsed part; returns null when nothing is known about the artifacts.
 * Timestamps not in seconds since the epoch are treated as ages in seconds relative to the observation.
 */
export function artifactCreditScenarios(inputs: ArtifactCreditRangeInputs): ArtifactCreditScenarios | null {
  const { grade, history, elapsedSeconds, durationSeconds, observedAt } = inputs;
  if (!(durationSeconds > 0) || !(elapsedSeconds >= 0)) return null;

  const knownEnd = Math.min(elapsedSeconds, durationSeconds);
  const futureSeconds = Math.max(durationSeconds - knownEnd, 0);

  let pastCredit: number | null = null;
  let historyBonuses: ArtifactBonuses | null = null;
  if (history && history.length > 0) {
    const integrated = buffHistoryCredit(grade, history, elapsedSeconds, knownEnd, observedAt);
    if (integrated) {
      pastCredit = integrated.credit;
      historyBonuses = integrated.bonuses;
    }
  }

  const equippedBonuses = artifactBonusesFromSet(inputs.equippedArtifacts);
  if (pastCredit === null && equippedBonuses) {
    // Without history, assume the equipped artifacts were used for the elapsed part.
    pastCredit = artifactCreditRate(grade, 1 + equippedBonuses.deflector, 1 + equippedBonuses.shipInABottle) * knownEnd;
  }

  const best = mergeArtifactBonuses(inputs.bestArtifacts, historyBonuses, equippedBonuses);
  if (!best) return null;

  const past = pastCredit ?? 0;
  const credit = (rate: number) => Math.min(10, (5 * (past + rate * futureSeconds)) / durationSeconds);
  const deflector = best.deflector;
  const shipInABottle = best.shipInABottle;
  return {
    credits: {
      none: credit(0),
      deflectorOnly: credit(artifactCreditRate(grade, 1 + deflector, 1)),
      both: credit(artifactCreditRate(grade, 1 + deflector, 1 + shipInABottle)),
    },
    best,
  };
}

export function artifactCreditRange(inputs: ArtifactCreditRangeInputs): ArtifactCreditRange {
  const scenarios = artifactCreditScenarios(inputs);
  if (!scenarios) return { min: 0, max: maxArtifactCredit(inputs.grade) };
  const credits: number[] = [];
  if (!hasDeflectorEquipped(inputs.equippedArtifacts)) credits.push(scenarios.credits.none);
  credits.push(scenarios.credits.deflectorOnly);
  if (hasDeflectorAndShipEquipped(inputs.equippedArtifacts)) credits.push(scenarios.credits.both);
  return { min: Math.min(...credits), max: Math.max(...credits) };
}

function artifactScenarioEggRates(
  forecast: ContractScoreForecast,
  best: ArtifactBonuses
): Record<ArtifactScenarioKey, number> | null {
  const { hourlyLayingRateUncapped, hourlyShippingCapacity, equippedArtifacts } = forecast;
  if (hourlyLayingRateUncapped == null || hourlyShippingCapacity == null || !equippedArtifacts) return null;
  const currentLayMultiplier = equippedArtifacts.eggLayingRateMultiplier;
  const currentShippingMultiplier = equippedArtifacts.shippingCapacityMultiplier;
  if (!(currentLayMultiplier > 0) || !(currentShippingMultiplier > 0)) return null;
  const baseLayRate = hourlyLayingRateUncapped / currentLayMultiplier;
  const baseShippingCapacity = hourlyShippingCapacity / currentShippingMultiplier;
  if (!(baseLayRate > 0) || !(baseShippingCapacity > 0)) return null;

  const multipliers =
    forecast.scenarioRates ?? assumedScenarioRates(equippedArtifacts, baseLayRate, baseShippingCapacity, best);
  if (!multipliers) return null;
  return {
    none: deliveredEggsPerHour(baseLayRate, baseShippingCapacity, multipliers.none),
    deflectorOnly: deliveredEggsPerHour(baseLayRate, baseShippingCapacity, multipliers.deflectorOnly),
    both: deliveredEggsPerHour(baseLayRate, baseShippingCapacity, multipliers.both),
  };
}

/**
 * Chicken runs credit R. A null run count awards full credit for co-ops with teammates, matching
 * the live estimate, since the co-op status does not reliably report runs sent.
 */
export function chickenRunCredit(
  grade: number,
  members: number,
  lengthSeconds: number,
  runsSent?: number | null
): number {
  const modern = isModernGrade(grade);
  const threshold = modern
    ? Math.min(20, Math.max(1, members - 1))
    : Math.min(20, (members * lengthSeconds) / (2 * SECONDS_PER_DAY));
  if (!(threshold > 0)) return 0;
  const runs = runsSent ?? (members > 1 ? Math.ceil(threshold) : 0);
  return (modern ? 5 : 6) * Math.min(1, runs / threshold);
}

export function tokenCredit(sent: number, received: number, boostTokenAllotment: number): number {
  const v = boostTokenAllotment <= 42 ? 3 : 0.07 * boostTokenAllotment;
  return (2 / v) * (Math.min(v, sent) + 4 * Math.min(v, Math.max(0, sent - received)));
}

// Maximum token credit T for C/B/A grades, reached with S >= V and U = 0: (2 / V) × (V + 4V) = 10.
const MAX_TOKEN_CREDIT = 10;

interface ContractScoreInputs {
  grade: number;
  lengthSeconds: number;
  durationSeconds: number;
  ratio: number;
  members: number;
  chickenRunsSent?: number | null;
  // Token credit T for C/B/A grades, e.g. computed with tokenCredit(). Ignored for AA/AAA.
  tokenCredit?: number;
}

export interface ContractScoreTotals extends ContractScoreInputs {
  artifactCredit: number;
}

export interface ContractScoreRangeTotals extends ContractScoreInputs {
  artifactCredit: ArtifactCreditRange;
}

export interface ContractScoreBreakdown {
  score: number;
  baseScore: number;
  gradeFactor: number;
  contributionFactor: number;
  speedFactor: number;
  ratio: number;
  artifactCredit: number;
  chickenRunCredit: number;
  tokenCredit: number;
  flatBonus: number;
  // Artifact buff rate integrated over the contract, matching the game's evaluation buffTimeValue.
  buffTimeValue: number;
  // (artifact + chicken run + token credit) / 19, matching the game's evaluation teamworkScore.
  teamworkScore: number;
}

export function contractScore(totals: ContractScoreTotals): ContractScoreBreakdown | null {
  const gradeFactor = GRADE_FACTORS[totals.grade];
  const lengthSeconds = totals.lengthSeconds;
  const durationSeconds = totals.durationSeconds;
  if (gradeFactor === undefined || !(lengthSeconds > 0) || !(durationSeconds > 0) || durationSeconds > lengthSeconds) {
    return null;
  }
  if (!Number.isFinite(totals.ratio) || totals.ratio < 0 || !Number.isFinite(totals.artifactCredit)) {
    return null;
  }

  const contribution = contributionFactor(totals.ratio);
  const speedFactor = 1 + 4 * Math.pow(1 - durationSeconds / lengthSeconds, 3);
  const baseScore = 187.5 * gradeFactor * contribution * (1 + lengthSeconds / (3 * SECONDS_PER_DAY)) * speedFactor;
  const artifact = Math.min(10, Math.max(0, totals.artifactCredit));
  const runs = chickenRunCredit(totals.grade, totals.members, lengthSeconds, totals.chickenRunsSent);
  const tokens = isModernGrade(totals.grade) ? 0 : Math.max(0, totals.tokenCredit ?? 0);
  const flatBonus = isModernGrade(totals.grade) ? 5 : 0;
  const score = Math.ceil(baseScore * (1 + (artifact + runs + tokens) / 100) * (1 + flatBonus / 100));
  // buffTimeValue = ∫b dt: b averaged over the contract is artifact/5, so the integral is
  // artifact × duration / 5. The game's teamworkScore is (artifact + runs + tokens) / 19.
  const buffTimeValue = (artifact * durationSeconds) / 5;
  const teamworkScore = (artifact + runs + tokens) / 19;

  return {
    score,
    baseScore,
    gradeFactor,
    contributionFactor: contribution,
    speedFactor,
    ratio: totals.ratio,
    artifactCredit: artifact,
    chickenRunCredit: runs,
    tokenCredit: tokens,
    flatBonus,
    buffTimeValue,
    teamworkScore,
  };
}

export interface ContractScoreRange {
  // Score with zero chicken runs, zero token credit, and the lower end of artifact credit.
  min: ContractScoreBreakdown;
  // Score with full chicken runs, maximum token credit for C/B/A grades, and the upper end of artifact
  // credit.
  max: ContractScoreBreakdown;
}

export function contractScoreRange(totals: ContractScoreRangeTotals): ContractScoreRange | null {
  const modern = isModernGrade(totals.grade);
  const min = contractScore({
    ...totals,
    artifactCredit: totals.artifactCredit.min,
    chickenRunsSent: 0,
    tokenCredit: 0,
  });
  const max = contractScore({
    ...totals,
    artifactCredit: totals.artifactCredit.max,
    chickenRunsSent: null,
    tokenCredit: modern ? 0 : MAX_TOKEN_CREDIT,
  });
  if (!min || !max) return null;
  return { min, max };
}

// Generic explanation of what the estimated score range is based on. The dashboard knows the
// player's artifact inventory, while the co-op page has to assume artifact loadouts from the
// equipped artifacts and buff history.
export const dashboardScoreRangeBasis =
  'Score range assumes 0 or max chicken runs, constant laying rate, and keeping current artifact loadouts.';

export const coopScoreRangeBasis =
  'Score range assumes 0 or max chicken runs, constant laying rate, and keeping current artifact loadouts.';

export interface ContractScoreForecast {
  grade: number;
  lengthSeconds: number;
  // Seconds since contract start at observation, used for buff history timestamps.
  elapsedSeconds: number;
  // Seconds from contract start to completion, actual or predicted.
  durationSeconds: number;
  coopCapacity: number;
  members: number;
  finalTarget: number;
  // Delivered eggs so far, unreported (offline) eggs, and the current delivered eggs per hour.
  eggsLaid: number;
  offlineEggs: number;
  eggsPerHour: number;
  // Unshipped-egg laying rate and shipping capacity, for artifact lay-rate adjustments.
  hourlyLayingRateUncapped?: number | null;
  hourlyShippingCapacity?: number | null;
  buffHistory?: readonly ei.ICoopBuffState[] | null;
  equippedArtifacts?: ArtifactSet | null;
  // Best Deflector and Ship in a Bottle bonuses available for the rest of the contract.
  bestArtifacts?: ArtifactBonuses | null;
  // Artifact rate multipliers per equipment scenario, e.g. computed from the player's inventory.
  scenarioRates?: ArtifactScenarioRates | null;
  completed?: boolean;
  observedAt: number;
}

function deliveredEggs(
  forecast: ContractScoreForecast,
  eggsPerHour: number,
  futureHours: number,
  completed: boolean
): number {
  if (completed) return forecast.eggsLaid;
  return forecast.eggsLaid + forecast.offlineEggs + eggsPerHour * futureHours;
}

/**
 * Forecasts a score range. Unknown inputs widen the range: chicken runs from zero to full credit,
 * token credit for C/B/A grades from zero to the maximum, and artifact credit over the remainder of
 * the contract from no Deflector or Ship in a Bottle to the best available bonuses. Each artifact
 * scenario also adjusts the projected laying rate for the equipment assumed for the remainder.
 */
export function forecastContractScore(forecast: ContractScoreForecast): ContractScoreRange | null {
  if (!(forecast.elapsedSeconds >= 0) || !(forecast.durationSeconds > 0)) return null;
  if (!(forecast.finalTarget > 0) || !(forecast.coopCapacity > 0)) return null;

  const knownEnd = Math.min(forecast.elapsedSeconds, forecast.durationSeconds);
  const futureHours = Math.max(forecast.durationSeconds - knownEnd, 0) / 3600;
  const completed = forecast.completed ?? false;

  const scenarios = artifactCreditScenarios({
    grade: forecast.grade,
    history: forecast.buffHistory,
    equippedArtifacts: forecast.equippedArtifacts,
    bestArtifacts: forecast.bestArtifacts,
    elapsedSeconds: forecast.elapsedSeconds,
    durationSeconds: forecast.durationSeconds,
    observedAt: forecast.observedAt,
  });

  const outcomes: { artifactCredit: number; eggsDelivered: number }[] = [];
  if (!scenarios) {
    // Nothing is known about the player's artifacts: range the artifact credit over the contract.
    const eggsDelivered = deliveredEggs(forecast, forecast.eggsPerHour, futureHours, completed);
    outcomes.push({ artifactCredit: 0, eggsDelivered });
    outcomes.push({ artifactCredit: maxArtifactCredit(forecast.grade), eggsDelivered });
  } else {
    const scenarioEggRates = artifactScenarioEggRates(forecast, scenarios.best);
    const scenarioKeys: ArtifactScenarioKey[] = [];
    if (!hasDeflectorEquipped(forecast.equippedArtifacts)) scenarioKeys.push('none');
    scenarioKeys.push('deflectorOnly');
    if (hasDeflectorAndShipEquipped(forecast.equippedArtifacts)) scenarioKeys.push('both');
    for (const key of scenarioKeys) {
      const eggsPerHour = scenarioEggRates ? scenarioEggRates[key] : forecast.eggsPerHour;
      outcomes.push({
        artifactCredit: scenarios.credits[key],
        eggsDelivered: deliveredEggs(forecast, eggsPerHour, futureHours, completed),
      });
    }
  }

  let min: ContractScoreBreakdown | null = null;
  let max: ContractScoreBreakdown | null = null;
  for (const outcome of outcomes) {
    const ratio = (outcome.eggsDelivered * forecast.coopCapacity) / forecast.finalTarget;
    const range = contractScoreRange({
      grade: forecast.grade,
      lengthSeconds: forecast.lengthSeconds,
      durationSeconds: forecast.durationSeconds,
      ratio,
      members: forecast.members,
      artifactCredit: { min: outcome.artifactCredit, max: outcome.artifactCredit },
    });
    if (!range) continue;
    if (!min || range.min.score < min.score) min = range.min;
    if (!max || range.max.score > max.score) max = range.max;
  }
  return min && max ? { min, max } : null;
}
