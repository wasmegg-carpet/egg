/**
 * Wait action payloads shared by the planners.
 */

/**
 * Payload for waiting for a fixed amount of time.
 */
export interface WaitForTimePayload {
  totalTimeSeconds: number;
  /** Set when the auto planner held the next action for the player's availability schedule
   *  (ascension-planner `lib/availability`). Absent on every other wait. */
  availability?: AvailabilityHold;
}

/** Why a wait was held for the player's schedule. */
export interface AvailabilityHold {
  /** What the held action needed: 'all' (a build or prestige) or 'shift' (a TE-phase shift). */
  need: 'all' | 'shift';
  /** What kind of action was held. */
  held: 'build' | 'shift' | 'prestige';
  /** The blocked stretch the wait sat out, [from, to) unix seconds. */
  from: number;
  to: number;
  /** The schedule's date that blocked it (YYYY-MM-DD), when a date did rather than the weekly hours. */
  date?: string;
}

/**
 * Payload for waiting for habs to fill.
 */
export interface WaitForFullHabsPayload {
  habCapacity: number;
  ihr: number;
  currentPopulation: number;
  totalTimeSeconds: number;
}

/**
 * Payload for waiting for the next research sale.
 */
export interface WaitForResearchSalePayload {
  totalTimeSeconds: number;
}

/**
 * Payload for waiting for the running research sale to end.
 */
export interface WaitForResearchSaleEndPayload {
  totalTimeSeconds: number;
}

/**
 * Payload for waiting for the next 2x earnings event.
 */
export interface WaitForEarningsBoostPayload {
  totalTimeSeconds: number;
}

/**
 * Payload for waiting for the running 2x earnings event to end.
 */
export interface WaitForEarningsBoostEndPayload {
  totalTimeSeconds: number;
}

/**
 * Payload for waiting without earnings, population growth, or egg shipping.
 */
export interface WaitWithoutEarningsPayload {
  totalTimeSeconds: number;
}
