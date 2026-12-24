/**
 * Laying while habs fill, for table builds (buildTable/cell.ts `BuildParams`) and Chain Finder: the
 * delivery rate climbs in a straight line from nothing to the build's peak over `fill` seconds, then
 * holds. The same curve as the auto planner's `DeliveryRamp` (auto/habGrowth.ts), with the population
 * told as seconds of hatching. Free of the simulator, so the Chain Finder worker stays small.
 */

/** Eggs laid in the first `seconds` on an egg whose habs started empty. */
export function rampEggs(seconds: number, rate: number, fill: number): number {
  return seconds < fill ? (rate * seconds * seconds) / (2 * fill) : rate * (seconds - fill / 2);
}

/** Seconds from empty habs to lay `eggs`: the inverse of `rampEggs`. */
export function rampSeconds(eggs: number, rate: number, fill: number): number {
  return eggs < (rate * fill) / 2 ? Math.sqrt((2 * fill * eggs) / rate) : eggs / rate + fill / 2;
}

/** A farm's place on the ramp, for each egg (table order): how long it has been laid on since its
 *  habs were empty. An egg not visited yet is at 0. */
export interface FarmRamp {
  fill: number;
  spent: number[];
}
