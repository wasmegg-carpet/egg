/**
 * Research instructions: replays a shift's planned research purchases the way a player can actually
 * follow them, as short instructions like "Lightweight Boxes (0 -> 6)".
 *
 * A shift plans its research as if offline earnings arrived continuously and every level were
 * bought the instant it became affordable. A player can't do that: offline earnings only land
 * after at least a minute away, and finding each research in a disorganized list is slow. So the
 * replay works in trips:
 *
 * - At each trip the player buys the longest run of the plan's next purchases that the bank covers
 *   right now, in plan order (stopping at the first one it can't afford, so plan priorities hold).
 * - That run is grouped into one instruction per research, sorted top to bottom in the game's
 *   research list (tier, then the game's own order), so the player scrolls one way only.
 * - The next trip is at least `offlineSeconds + syncSeconds` later, and no sooner than the next
 *   planned purchase can be afforded. The first trip is at the start, on whatever is already banked.
 *
 * Each instruction of two or more purchases gets a note ahead of it ("Max Hover Upgrades",
 * "Lightweight Boxes (0 -> 6)"), which the planners' history shows as one collapsible row with the
 * purchases inside (lib/planners/actions/smartBuyGroups.ts). A single purchase gets no note. When a
 * trip finishes whole tiers, those tiers' purchases are one instruction instead ("Max Tier 2",
 * "Max Tiers 1-5"): next to each other in the list, and how a player would say it.
 *
 * Events, for shifts that cross them (C2 and C3 more than C1): prices and waits come from
 * `createMilestoneShiftHelpers`, which steps across research-sale and earnings-boost boundaries and
 * prices each purchase at the moment it lands. Two rules keep the replay from undoing what the plan
 * timed on purpose:
 *
 * - Nothing is bought before the plan bought it. The plan buys as soon as it can afford something
 *   unless it chose to wait (for a research sale, a 2x earnings boost, a Tier 13 attempt), and
 *   buying early then would undo that choice, such as paying full price the hour before a sale.
 * - When a sale is on and the next trip would land after it ends, there's an extra trip just
 *   before the end, so purchases the bank covers by then still get the sale price.
 * - A purchase the plan made during a sale that the replay can't make before that sale ends (the
 *   plan bought it in the sale's last minute or so, and the replay runs about that far behind) is
 *   not bought at full price straight after: the plan chose it at the sale price, and at full price
 *   it costs over three times as much. It waits for the plan's next purchase of the same research
 *   and is bought just before it, since the plan wants that later, dearer level at whatever price
 *   it pays then. When the plan buys no more of that research in the shift, it is dropped.
 *
 * Shifts use it through `asResearchInstructions`, which does nothing unless
 * `context.researchInstructions` is set.
 *
 * Availability holds come from `buyResearch` too: a trip that lands in unavailable time waits for
 * the next available moment.
 */
import type { Action } from '@/types/actions/meta';
import { createSimAction } from '@/types/actions/meta';
import type { EngineState, SimulationContext, ShiftResult } from '../../types';
import { getCommonResearches, getResearchById } from '../../../calculations/commonResearch';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { isResearchSaleActive, getNextSaleEnd } from 'lib/planners/events';
import { buildMaxResearchNotePayload } from 'lib/planners/actions/notes';
import { createMilestoneShiftHelpers } from './milestones';

export interface PlannedPurchase {
  researchId: string;
  /** The level this purchase reaches (one level per purchase). */
  toLevel: number;
  /** When the plan bought it, unix seconds. */
  plannedAbsTime: number;
}

export interface ResearchInstructionOptions {
  /** How long a player must stay offline for offline earnings to count. */
  offlineSeconds?: number;
  /** Time the game takes to sync on coming back, earning offline. The plan assumes none. */
  syncSeconds?: number;
}

const DEFAULT_OFFLINE_SECONDS = 60;
/** A purchase that needs no more than this much saving counts as affordable now: float residue. */
const AFFORDABLE_EPSILON_SECONDS = 1e-3;
/** The extra trip before a sale ends lands this long before the end. */
const BEFORE_SALE_END_SECONDS = 1;
/** A purchase counts as planned for later only when it's this far off: the plan's own short waits
 *  (a fraction of a second of saving between buys) aren't choices to wait. */
const PLANNED_LATER_SECONDS = 1;

/** Each research's position in the game's research list: tier, then the game's own order (the
 *  order `getCommonResearches` keeps). */
let listPosition: Map<string, number> | null = null;
export function researchListPosition(researchId: string): number {
  if (!listPosition) listPosition = new Map(getCommonResearches().map((r, i) => [r.id, i]));
  return listPosition.get(researchId) ?? Number.MAX_SAFE_INTEGER;
}

/**
 * The research purchases in `actions`, with when each lands. `baseAbsTime` is the unix time at the
 * start of `actions`; every action's `totalTimeSeconds` moves the clock.
 */
export function plannedPurchases(actions: Action[], baseAbsTime: number): PlannedPurchase[] {
  const out: PlannedPurchase[] = [];
  let t = baseAbsTime;
  for (const action of actions) {
    t += action.totalTimeSeconds || 0;
    if (action.type !== 'buy_research') continue;
    const payload = action.payload as { researchId: string; toLevel: number };
    out.push({ researchId: payload.researchId, toLevel: payload.toLevel, plannedAbsTime: t });
  }
  return out;
}

/** The note for finishing tiers `first` through `last`. */
export function tierInstructionLabel(first: number, last: number): string {
  return first === last ? `Max Tier ${first}` : `Max Tiers ${first}-${last}`;
}

/** The note an instruction gets: "Max X" when it ends at max level, otherwise "X (a -> b)". */
export function instructionLabel(researchId: string, fromLevel: number, toLevel: number): string {
  const research = getResearchById(researchId);
  const name = research?.name ?? researchId;
  return research && toLevel >= research.levels ? `Max ${name}` : `${name} (${fromLevel} -> ${toLevel})`;
}

/**
 * Buys `purchases` from `startState` as research instructions (see the module comment). Purchases
 * are bought in full, whatever the time: the result's `elapsedSeconds` is how long a player takes
 * to follow the plan, which is longer than the plan's own continuous-buying time.
 */
export function replayAsInstructions(
  startState: EngineState,
  context: SimulationContext,
  purchases: PlannedPurchase[],
  options: ResearchInstructionOptions = {}
): ShiftResult {
  const tripGap = (options.offlineSeconds ?? DEFAULT_OFFLINE_SECONDS) + (options.syncSeconds ?? 0);
  const helpers = createMilestoneShiftHelpers(startState, context);
  const host = helpers.deferralHost;
  const actions = helpers.getActions();

  const levelNow = (id: string) => helpers.getState().researchLevels[id] || 0;
  // Purchases the replay can't make (already at or past that level) are dropped rather than
  // stalling everything behind them.
  const pending = purchases.filter(p => levelNow(p.researchId) < p.toLevel).map(p => ({ ...p }));
  let head = 0;
  let lastTripElapsed = -Infinity;

  const affordableNow = (id: string): boolean => {
    const preview = helpers.previewPurchase(id);
    return preview !== null && preview.waitSeconds <= AFFORDABLE_EPSILON_SECONDS;
  };

  // The plan chose to wait for this one (a sale, a boost): not before it.
  const plannedLater = (p: PlannedPurchase): boolean => p.plannedAbsTime - helpers.getAbsTime() > PLANNED_LATER_SECONDS;

  // Planned in a sale that is now over: never bought at full price instead.
  const missedSale = (p: PlannedPurchase): boolean => {
    const now = helpers.getAbsTime();
    return now > p.plannedAbsTime && isResearchSaleActive(p.plannedAbsTime) && !isResearchSaleActive(now);
  };
  /** Moves a missed sale purchase at `head` to just before the plan's next purchase of the same
   *  research, or drops it when there is none. */
  const deferMissedSale = () => {
    const missed = pending[head];
    const next = pending.findIndex((p, i) => i > head && p.researchId === missed.researchId);
    pending.splice(head, 1);
    if (next < 0) return;
    missed.plannedAbsTime = pending[next - 1].plannedAbsTime;
    pending.splice(next - 1, 0, missed);
  };

  /** How many of the next pending purchases this trip covers, in plan order. Dry run: rolled back. */
  const tripLength = (): number => {
    const cp = host.checkpoint();
    let count = 0;
    for (let i = head; i < pending.length; i++) {
      const p = pending[i];
      if (levelNow(p.researchId) !== p.toLevel - 1) break;
      if (missedSale(p) || plannedLater(p) || !affordableNow(p.researchId)) break;
      if (!helpers.buyResearch(p.researchId, Infinity)) break;
      count++;
    }
    host.restore(cp);
    return count;
  };

  const pushNote = (label: string, purchaseCount: number) => {
    const payload = buildMaxResearchNotePayload(label, purchaseCount);
    if (!payload) return;
    const note = createSimAction('notification', payload, 0);
    note.endState = computeSnapshot(helpers.getState(), context, { skipGrowth: true });
    note.totalTimeSeconds = 0;
    actions.push(note);
  };

  /** Buys the trip's purchases as instructions, sorted down the research list. */
  const buyTrip = (count: number) => {
    const trip = pending.slice(head, head + count);
    head += count;
    // Each research's levels stay in plan order; researches go top to bottom.
    const byResearch = new Map<string, PlannedPurchase[]>();
    for (const p of trip) {
      const list = byResearch.get(p.researchId);
      if (list) list.push(p);
      else byResearch.set(p.researchId, [p]);
    }
    const instructions = [...byResearch.entries()].sort(
      ([a], [b]) => researchListPosition(a) - researchListPosition(b)
    );

    // Tiers every research of which is at max once this trip is done.
    const levelAfter = (id: string) => Math.max(levelNow(id), byResearch.get(id)?.at(-1)?.toLevel ?? 0);
    const tierOf = (id: string) => getResearchById(id)?.tier ?? 0;
    const finishedTiers = new Set(
      [...new Set(instructions.map(([id]) => tierOf(id)))].filter(tier =>
        getCommonResearches()
          .filter(r => r.tier === tier)
          .every(r => levelAfter(r.id) >= r.levels)
      )
    );

    const buyLevels = (id: string, levels: PlannedPurchase[]) => {
      for (let i = 0; i < levels.length; i++) helpers.buyResearch(id, Infinity);
    };

    for (let i = 0; i < instructions.length; ) {
      const [id, levels] = instructions[i];
      const tier = tierOf(id);
      if (finishedTiers.has(tier)) {
        // A run of finished tiers, one after another in the list: one instruction.
        let j = i;
        let lastTier = tier;
        while (j < instructions.length) {
          const t = tierOf(instructions[j][0]);
          if (!finishedTiers.has(t) || t > lastTier + 1) break;
          lastTier = t;
          j++;
        }
        const block = instructions.slice(i, j);
        const count = block.reduce((n, [, l]) => n + l.length, 0);
        if (count > 1) pushNote(tierInstructionLabel(tier, lastTier), count);
        for (const [blockId, blockLevels] of block) buyLevels(blockId, blockLevels);
        i = j;
        continue;
      }
      const from = levels[0].toLevel - 1;
      const to = levels[levels.length - 1].toLevel;
      if (levels.length > 1) pushNote(instructionLabel(id, from, to), levels.length);
      buyLevels(id, levels);
      i++;
    }
  };

  let guard = 0;
  while (head < pending.length && guard++ < 100_000) {
    const count = tripLength();
    if (count > 0) {
      buyTrip(count);
      lastTripElapsed = helpers.getElapsedSeconds();
      continue;
    }

    const next = pending[head];
    if (missedSale(next)) {
      deferMissedSale();
      continue;
    }
    if (levelNow(next.researchId) >= next.toLevel) {
      head++;
      continue;
    }
    const preview = helpers.previewPurchase(next.researchId);
    if (preview === null || levelNow(next.researchId) !== next.toLevel - 1) {
      // Can't be bought from here (a lower level is missing, or its tier is locked): skip it.
      head++;
      continue;
    }

    const now = helpers.getElapsedSeconds();
    const absNow = helpers.getAbsTime();
    let target = Math.max(lastTripElapsed + tripGap, now + preview.waitSeconds);
    if (plannedLater(next)) target = Math.max(target, now + (next.plannedAbsTime - absNow));

    // A sale is on and the next trip would miss its end: go back just before it ends instead, if a
    // full trip fits by then.
    if (isResearchSaleActive(absNow)) {
      const beforeEnd = now + (getNextSaleEnd(absNow) - absNow) - BEFORE_SALE_END_SECONDS;
      if (
        target > beforeEnd &&
        beforeEnd > now + AFFORDABLE_EPSILON_SECONDS &&
        beforeEnd >= lastTripElapsed + tripGap
      ) {
        target = beforeEnd;
      }
    }

    // Always move forward, so a trip that buys nothing can't repeat at the same moment.
    helpers.advanceTime(Math.max(target - now, AFFORDABLE_EPSILON_SECONDS));
  }

  mergeBackToBackWaits(actions);

  return {
    actions: helpers.getActions(),
    elapsedSeconds: helpers.getElapsedSeconds(),
    endState: helpers.getState(),
  };
}

/**
 * Folds each plain `wait_for_time` straight after another into that one, in place. A trip's wait
 * can be followed by a float-residue wait (around 1e-14 s) that `buyResearch` logs when the bank
 * comes up a rounding error short. Loading a plan folds only the wait right before a purchase into
 * it (stores/actions/io.ts), so the residue became the purchase's "Save 0s" and the real wait was
 * left as its own row between purchases. Availability holds stay their own row.
 */
export function mergeBackToBackWaits(actions: Action[]): void {
  const isPlainWait = (a: Action | undefined) =>
    a?.type === 'wait_for_time' && !(a.payload as { availability?: unknown }).availability;
  let out = 0;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const prev = out > 0 ? actions[out - 1] : undefined;
    if (isPlainWait(action) && isPlainWait(prev)) {
      const seconds = (prev!.totalTimeSeconds || 0) + (action.totalTimeSeconds || 0);
      prev!.totalTimeSeconds = seconds;
      prev!.payload = { ...prev!.payload, totalTimeSeconds: seconds };
      prev!.bankDelta = (prev!.bankDelta || 0) + (action.bankDelta || 0);
      prev!.endState = action.endState;
      continue;
    }
    actions[out++] = action;
  }
  actions.length = out;
}

/** Where a shift's research starts: what `asResearchInstructions` replays from. */
export interface ResearchStart {
  state: EngineState;
  elapsedSeconds: number;
  /** How many of the shift's actions come before its research (the shift itself, holds). */
  actionsLength: number;
}

/**
 * A shift's result with its research replayed as instructions, when `context.researchInstructions`
 * is set; otherwise `result` as it is. `start` is the shift's state and actions where its research
 * begins: everything after that is replaced by the replay, so only research purchases (and the
 * waits, sale and boost toggles and notes around them) may follow it.
 * The replay ends right after its last purchase, as every shift does.
 */
export function asResearchInstructions(
  context: SimulationContext,
  start: ResearchStart,
  result: ShiftResult,
  options?: ResearchInstructionOptions
): ShiftResult {
  if (!context.researchInstructions) return result;
  const startAbsTime = context.ascensionStartTime + ((start.state.lastStepTime || 0) - context.planStartOffset);
  const purchases = plannedPurchases(result.actions.slice(start.actionsLength), startAbsTime);
  if (purchases.length === 0) return result;
  const replay = replayAsInstructions(start.state, context, purchases, options);
  return {
    actions: [...result.actions.slice(0, start.actionsLength), ...replay.actions],
    elapsedSeconds: start.elapsedSeconds + replay.elapsedSeconds,
    endState: replay.endState,
  };
}
