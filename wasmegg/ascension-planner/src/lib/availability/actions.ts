/**
 * Which actions a player's availability gates (PLAN.md §4). Every action type is classified here; the
 * `Record<ActionType, …>` makes TypeScript refuse a new action type until it is.
 */
import type { ActionType } from '@/types/actions';
import type { Level } from './schedule';

/**
 * - prestige: starts an ascension (needs 'all', except the chain's last prestige).
 * - build: a purchase or a loadout change in the build phase (needs 'all').
 * - shift: one tap after an alarm (needs 'shift'). A build-phase shift is `build` instead (`classOf`).
 * - marker: calendar or bookkeeping the player doesn't do (never gated).
 * - wait: time passing (never gated).
 */
export type ActionClass = 'prestige' | 'build' | 'shift' | 'marker' | 'wait';

export const ACTION_CLASS: Record<ActionType, ActionClass> = {
  start_ascension: 'prestige',

  buy_vehicle: 'build',
  buy_hab: 'build',
  buy_research: 'build',
  buy_train_car: 'build',
  buy_silo: 'build',
  launch_missions: 'build',
  store_fuel: 'build',
  remove_fuel: 'build',
  change_artifacts: 'build',
  equip_artifact_set: 'build',
  update_artifact_set: 'build',

  shift: 'shift',

  toggle_sale: 'marker',
  toggle_earnings_boost: 'marker',
  wait_for_research_sale: 'marker',
  wait_for_research_sale_end: 'marker',
  wait_for_earnings_boost: 'marker',
  wait_for_earnings_boost_end: 'marker',
  notification: 'marker',
  // Includes the defer-for-earnings boost credit: decided to be a system action.
  modify_bank: 'marker',

  wait_for_time: 'wait',
  wait_for_te: 'wait',
  wait_for_full_habs: 'wait',
  wait_for_gems: 'wait',
  wait_for_missions: 'wait',
  wait_for_no_earnings: 'wait',
};

/**
 * An action's class where it happens. A shift in the build phase is followed straight away by the
 * next egg's purchases, so "shifts only" time is no use to it: it is `build`. `buildPhase` is true
 * for every shift up to and including the one into the egg that makes the build's last purchases.
 */
export function classOf(type: ActionType, where: { buildPhase: boolean } = { buildPhase: false }): ActionClass {
  const cls = ACTION_CLASS[type];
  return cls === 'shift' && where.buildPhase ? 'build' : cls;
}

/** The level an action of class `cls` needs. `lastPrestige`: the chain's final prestige, after which
 *  nothing follows, so its timing doesn't matter. */
export function levelFor(cls: ActionClass, { lastPrestige = false } = {}): Level {
  if (cls === 'build') return 'all';
  if (cls === 'prestige') return lastPrestige ? 'none' : 'all';
  if (cls === 'shift') return 'shift';
  return 'none';
}

/** Whether the player does this action themselves (as opposed to time passing or the calendar). */
export function isPlayerAction(type: ActionType): boolean {
  const cls = ACTION_CLASS[type];
  return cls === 'prestige' || cls === 'build' || cls === 'shift';
}

type Hold = { need: 'all' | 'shift'; held: 'build' | 'shift' | 'prestige'; from: number; to: number; date?: string };

const holdOf = (action: { type: ActionType; payload: unknown }): Hold | undefined =>
  action.type.startsWith('wait_for_') ? (action.payload as { availability?: Hold })?.availability : undefined;

/** Whether `action` is (part of) a wait the planner added to hold for the player's schedule. */
export function isAvailabilityHold(action: { type: ActionType; payload: unknown }): boolean {
  return !!holdOf(action);
}

/** One hold for the schedule, however many waits it took (a sale or boost boundary splits one). */
export interface HoldSummary extends Hold {
  seconds: number;
}

/** The holds in an action list, in order. */
export function availabilityHolds(
  actions: readonly { type: ActionType; payload: unknown; totalTimeSeconds?: number }[]
): HoldSummary[] {
  const out: HoldSummary[] = [];
  let last: Hold | undefined;
  for (const a of actions) {
    const h = holdOf(a);
    if (!h) continue;
    if (!last || last.from !== h.from || last.to !== h.to || last.need !== h.need) out.push({ ...h, seconds: 0 });
    out[out.length - 1].seconds += a.totalTimeSeconds || 0;
    last = h;
  }
  return out;
}

/** "Plan adjusted N times for availability": the holds in an action list. */
export function countAvailabilityHolds(actions: readonly { type: ActionType; payload: unknown }[]): number {
  return availabilityHolds(actions).length;
}
