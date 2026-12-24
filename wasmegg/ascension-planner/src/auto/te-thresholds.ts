import { eggsOver, secondsForEggs, type DeliveryRamp } from './habGrowth';
import { TE_BREAKPOINTS, countTEThresholdsPassed, getThresholdForTE } from '@/lib/truthEggs';

/**
 * How many TE are earned in a given time at a constant ELR, or climbing to it along `ramp`?
 */
export function computeTEEarned(
  currentEggsDelivered: number,
  elrPerSecond: number,
  durationSeconds: number,
  ramp?: DeliveryRamp,
): { teEarned: number; finalEggsDelivered: number } {
  const finalEggsDelivered = currentEggsDelivered + eggsOver(durationSeconds, elrPerSecond, ramp);
  const startTE = countTEThresholdsPassed(currentEggsDelivered);
  const endTE = countTEThresholdsPassed(finalEggsDelivered);
  
  return {
    teEarned: endTE - startTE,
    finalEggsDelivered,
  };
}

/**
 * How long to earn N more TE at a constant ELR, or climbing to it along `ramp`?
 */
export function timeToEarnTE(
  currentEggsDelivered: number,
  elrPerSecond: number,
  targetAdditionalTE: number,
  ramp?: DeliveryRamp,
): number {
  if (targetAdditionalTE <= 0) return 0;
  if (elrPerSecond <= 0) return Infinity;

  const currentTE = countTEThresholdsPassed(currentEggsDelivered);
  const targetTE = currentTE + targetAdditionalTE;
  
  // If target exceeds max TE per egg
  if (targetTE > TE_BREAKPOINTS.length) return Infinity;

  const targetThreshold = getThresholdForTE(targetTE);
  const needed = targetThreshold - currentEggsDelivered;
  
  // Add a tiny buffer (1ms) to ensure we cross the threshold despite floating point noise.
  // This prevents rounding errors where computeTEEarned might report targetTE - 1
  // because the final egg count was 3.4029999999999998e19 instead of 3.403e19.
  return Math.max(0, secondsForEggs(needed, elrPerSecond, ramp) + 0.001);
}

/**
 * Given a variable ELR (changes at specific timestamps), track TE earned.
 */
export function computeTEEarnedVariableRate(
  currentEggsDelivered: number,
  elrSegments: { startTime: number; endTime: number; elrPerSecond: number }[],
): { teEarned: number; finalEggsDelivered: number } {
  let eggsDelivered = currentEggsDelivered;
  const startTE = countTEThresholdsPassed(currentEggsDelivered);

  for (const segment of elrSegments) {
    const duration = segment.endTime - segment.startTime;
    if (duration > 0) {
      eggsDelivered += segment.elrPerSecond * duration;
    }
  }

  const endTE = countTEThresholdsPassed(eggsDelivered);
  
  return {
    teEarned: endTE - startTE,
    finalEggsDelivered: eggsDelivered,
  };
}
