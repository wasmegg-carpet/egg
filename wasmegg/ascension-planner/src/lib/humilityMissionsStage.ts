import { ei } from 'lib';
import {
  createEmptyFuelAmounts,
  createSimAction,
  generateActionId,
  type Action,
  type ActionPayloadMap,
  type ActionType,
  type CalculationsSnapshot,
  type LaunchMissionsPayload,
  type VirtueEgg,
} from '@/types';
import { simulate } from 'lib/planners/engine/simulate';
import { applyAction, getActionDuration } from '@/engine/apply';
import { createBaseEngineState } from 'lib/planners/engine/adapter';
import { computeSnapshot } from 'lib/planners/engine/compute';
import type { EngineState, SimulationContext } from '@/engine/types';
import { TANK_CAPACITIES } from '@/stores/fuelTank';
import { fuelForLaunches, launchCost } from 'lib/planners/rockets/launches';
import {
  fuelShortfalls,
  humilityVisitInsertIndex,
  humilityVisitRuns,
  HumilityMissionsError,
  launchSchedule,
  resolveLaunches,
  type HumilityMissionsVisit,
  type ResolvedLaunch,
} from './humilityMissions';

// The `humility-plan:` prefix predates the humility missions rename and is kept so existing planner
// saves keep their staged markers.
export function humilitySourceTag(visitId: string): string {
  return `humility-plan:${visitId}`;
}

function validateTank(amounts: Record<VirtueEgg, number>, level: number): void {
  const capacity = TANK_CAPACITIES[level];
  const total = Object.values(amounts).reduce((sum, amount) => sum + amount, 0);
  if (capacity === undefined || !Number.isFinite(total) || total > capacity + capacity * 1e-12) {
    throw new HumilityMissionsError(
      `These missions would overflow the fuel tank (${total} eggs; capacity ${capacity ?? 0}).`
    );
  }
}

/** Tags of the visits after `visitId` in the plan: what they have staged is theirs. */
export function laterVisitTags(actions: readonly Action[], visitId: string): Set<string> {
  const ids = humilityVisitRuns(actions).map(run => run.visitId);
  const at = ids.indexOf(visitId);
  return new Set(at < 0 ? [] : ids.slice(at + 1).map(humilitySourceTag));
}

/**
 * Fuel stored in `actions` for the visits in `tags`. It is in the tank, but held for a launch after the current visit's,
 * which must not count on it.
 */
export function fuelStoredFor(tags: ReadonlySet<string>, actions: readonly Action[]): Record<VirtueEgg, number> {
  const held = createEmptyFuelAmounts();
  for (const action of actions) {
    if (action.type === 'store_fuel' && action.sourceTag !== undefined && tags.has(action.sourceTag)) {
      held[action.payload.egg] += action.payload.amount;
    }
  }
  return held;
}

/** What the tank holds just before `actions[index]`, less what is stored there for later visits. */
function tankBefore(
  actions: readonly Action[],
  index: number,
  laterTags: ReadonlySet<string>
): Record<VirtueEgg, number> {
  const tank = { ...actions[index - 1].endState.fuelTankAmounts };
  const held = fuelStoredFor(laterTags, actions.slice(0, index));
  for (const egg of Object.keys(held) as VirtueEgg[]) tank[egg] = Math.max(0, (tank[egg] ?? 0) - held[egg]);
  return tank;
}

// Account for fuel spent between an earlier egg visit and the new launch, including
// consumption that the original simulation clamped to an empty tank.
function fuelToStore(
  actions: Action[],
  egg: VirtueEgg,
  required: number,
  insertIndex: number,
  launchIndex: number,
  laterTags: ReadonlySet<string>
): number {
  let needed = required;
  for (let i = launchIndex - 1; i >= insertIndex && needed > 0; i--) {
    const action = actions[i];
    const held = action.sourceTag !== undefined && laterTags.has(action.sourceTag);
    if (action.type === 'store_fuel' && action.payload.egg === egg && !held)
      needed = Math.max(0, needed - action.payload.amount);
    if (action.type === 'remove_fuel' && action.payload.egg === egg) needed += action.payload.amount;
    if (action.type === 'launch_missions') needed += action.payload.fuelConsumed[egg] ?? 0;
  }
  return Math.max(0, needed - tankBefore(actions, insertIndex, laterTags)[egg]);
}

/** Fuel storage is limited by the minimum free tank space until launch,
 * after accounting for earlier stores. */
function tankSpace(actions: readonly Action[]) {
  const free = actions.map(({ endState }) => {
    const stored = Object.values(endState.fuelTankAmounts).reduce((sum, amount) => sum + amount, 0);
    return (TANK_CAPACITIES[endState.tankLevel] ?? 0) - stored;
  });
  return function claim(from: number, until: number, wanted: number): number {
    let amount = wanted;
    for (let i = from; i < until; i++) amount = Math.min(amount, free[i]);
    if (!(amount > 0)) return 0;
    for (let i = from; i < until; i++) free[i] -= amount;
    return amount;
  };
}

function launchPayload(
  launches: ResolvedLaunch[],
  visit: HumilityMissionsVisit,
  context: SimulationContext
): { payload: LaunchMissionsPayload; cost: number } {
  const schedule = launchSchedule(launches, context.epicResearchLevels['afx_mission_time'] ?? 0);
  return {
    payload: {
      missions: launches.map(launch => ({ ...launch })),
      // The optimizer has laid these launches out within its makespan, which the greedy schedule can miss.
      totalTimeSeconds: Math.min(schedule.totalSeconds, visit.makespanSeconds),
      totalMissions: schedule.totalMissions,
      fuelConsumed: fuelForLaunches(launches),
      savesInFlight: true,
    },
    cost: launchCost(launches),
  };
}

// The launch is priced at the earnings rate of whichever set is on when it goes. The elr set lays
// eggs faster but can earn thousands of times less offline, so a launch the optimizer budgeted
// against the earnings set can spend weeks saving under elr; swapping just for the launch is only
// offered when both sets are known and the plan is on elr at that point.
function canSwapToEarningsSet(previous: CalculationsSnapshot): boolean {
  return previous.activeArtifactSet === 'elr' && previous.artifactSets.earnings !== null;
}

export interface LaunchDurations {
  seconds: number;
  /** Absent when no swap can be offered. */
  withEarningsSet?: number;
}

/** How long the visit's launch would take from where it will be inserted, on each set. */
export function previewLaunchDurations(
  actions: readonly Action[],
  visit: HumilityMissionsVisit,
  context: SimulationContext
): LaunchDurations | null {
  const tag = humilitySourceTag(visit.visitId);
  const untagged = actions.filter(action => action.sourceTag !== tag);
  const launchIndex = humilityVisitInsertIndex(untagged, visit.visitId);
  if (launchIndex === null || launchIndex === 0) return null;
  const previous = untagged[launchIndex - 1].endState;
  const { payload, cost } = launchPayload(resolveLaunches(visit), visit, context);
  const launch = createSimAction('launch_missions', payload, cost);
  const durations: LaunchDurations = { seconds: getActionDuration(launch, previous, context) };
  if (canSwapToEarningsSet(previous)) {
    const swapped = applyAction(
      createBaseEngineState(previous),
      createSimAction('equip_artifact_set', { setName: 'earnings' })
    );
    durations.withEarningsSet = getActionDuration(
      launch,
      computeSnapshot(swapped, context, { skipEpochConversion: true }),
      context
    );
  }
  return durations;
}

export interface StageOptions {
  /** Equip the earnings set for the launch and put the elr set back after it. */
  equipEarningsSet?: boolean;
}

/** Build and validate a replacement without mutating the live plan. */
export function stageHumilityVisit(
  original: Action[],
  visit: HumilityMissionsVisit,
  base: EngineState,
  context: SimulationContext,
  options: StageOptions = {}
): { actions: Action[]; initialEgg?: VirtueEgg } {
  const tag = humilitySourceTag(visit.visitId);
  let actions = simulate(
    original.filter(action => action.sourceTag !== tag),
    context,
    base
  );
  let launchIndex = humilityVisitInsertIndex(actions, visit.visitId);
  if (launchIndex === null)
    throw new HumilityMissionsError(`This plan no longer has the visit ${visit.label} was solved for.`);
  let arrivalIndex = actions.findIndex(action => action.id === visit.visitId);
  const laterTags = laterVisitTags(actions, visit.visitId);
  const launches = resolveLaunches(visit);
  const required = fuelForLaunches(launches);
  // Check capacity before expanding launches. Humility is produced on the farm
  // and needs no tank space, matching stores/rockets.ts isOverBudget.
  validateTank({ ...required, humility: 0 }, actions[launchIndex - 1].endState.tankLevel);

  let initialEgg: VirtueEgg | undefined;
  if (arrivalIndex === 0 && actions[0].type === 'start_ascension') {
    initialEgg = fuelShortfalls(required, tankBefore(actions, launchIndex, laterTags)).find(
      fuel => fuel.egg !== 'humility'
    )?.egg;
    if (initialEgg) {
      const start = actions[0];
      const initialFarmState = start.payload.initialFarmState;
      const fuelStart: Action<'start_ascension'> = {
        ...start,
        id: generateActionId(),
        payload: {
          ...start.payload,
          initialEgg,
          ...(initialFarmState && {
            initialFarmState: { ...initialFarmState, eggType: ei.Egg[initialEgg.toUpperCase() as keyof typeof ei.Egg] },
          }),
        },
      };
      // Keep the visit id on its new incoming shift so exports and restaging still find it.
      const arrival = {
        ...createSimAction('shift', { fromEgg: initialEgg, toEgg: 'humility', newShiftCount: 0 }),
        id: visit.visitId,
        timestamp: Date.now(),
      };
      base = { ...base, currentEgg: initialEgg };
      actions = simulate([fuelStart, arrival, ...actions.slice(1)], context, base);
      arrivalIndex = 1;
      launchIndex = humilityVisitInsertIndex(actions, visit.visitId)!;
    }
  }

  const insertions = new Map<number, Action[]>();
  const timestamp = Date.now();
  function action<T extends ActionType>(type: T, payload: ActionPayloadMap[T], cost = 0): Action<T> {
    return { ...createSimAction(type, payload, cost), id: generateActionId(), timestamp, sourceTag: tag };
  }
  function insert(index: number, additions: Action[]): void {
    insertions.set(index, [...(insertions.get(index) ?? []), ...additions]);
  }
  /** Weaves the pending insertions, indexed against `source`, into it, and takes them. */
  function weave(source: Action[]): Action[] {
    const candidate: Action[] = [];
    for (let i = 0; i <= source.length; i++) {
      candidate.push(...(insertions.get(i) ?? []));
      if (i < source.length) candidate.push(source[i]);
    }
    insertions.clear();
    return candidate;
  }

  // Only the four eggs that have to be tanked. A store is how fuel for an egg the farm is not
  // producing at launch time gets into the tank, so each one is placed in that egg's own visit;
  // Humility needs none, because the farm is producing Humility right up to the launch.
  const claim = tankSpace(actions);
  for (const { egg } of fuelShortfalls(required, tankBefore(actions, launchIndex, laterTags))) {
    if (egg === 'humility') continue;
    let eggIndex = arrivalIndex - 1;
    while (eggIndex >= 0 && actions[eggIndex].endState.currentEgg !== egg) eggIndex--;
    if (eggIndex < 0) continue;
    // That search reaches back across earlier Humility launches, which hold their own fuel in the
    // tank until they go, so this visit takes only what fits the whole way from there. Storing the
    // full amount is what would overflow the earlier launch; the rest is picked up below.
    const insertIndex = eggIndex + 1;
    const wanted = fuelToStore(actions, egg, required[egg], insertIndex, launchIndex, laterTags);
    const amount = claim(insertIndex - 1, arrivalIndex, wanted);
    if (amount > 0) insert(insertIndex, [action('store_fuel', { egg, amount, timeSeconds: 0 })]);
  }
  const filled = insertions.size > 0 ? simulate(weave(actions), context, base) : actions;
  arrivalIndex = filled.findIndex(step => step.id === visit.visitId);
  launchIndex = humilityVisitInsertIndex(filled, visit.visitId)!;
  const previous = filled[launchIndex - 1].endState;

  // Store remaining fuel in new egg visits: shift, refill habs, then store.
  // Simulation recalculates these seed payloads against the post-shift state.
  const newPhases: Action[] = [];
  for (const { egg } of fuelShortfalls(required, tankBefore(filled, launchIndex, laterTags))) {
    if (egg === 'humility') continue;
    newPhases.push(
      action('shift', { fromEgg: previous.currentEgg, toEgg: egg, newShiftCount: 0 }),
      action('wait_for_full_habs', {
        habCapacity: previous.habCapacity,
        ihr: previous.offlineIHR,
        currentPopulation: 1,
        totalTimeSeconds: 0,
      }),
      action('store_fuel', {
        egg,
        amount: fuelToStore(filled, egg, required[egg], arrivalIndex, launchIndex, laterTags),
        timeSeconds: 0,
      })
    );
  }
  insert(arrivalIndex, newPhases);

  const { payload, cost } = launchPayload(launches, visit, context);
  const launch = action('launch_missions', payload, cost);
  const swap = options.equipEarningsSet && canSwapToEarningsSet(previous);
  insert(
    launchIndex,
    swap
      ? [
          action('equip_artifact_set', { setName: 'earnings' }),
          launch,
          action('equip_artifact_set', { setName: 'elr' }),
        ]
      : [launch]
  );

  const result = simulate(weave(filled), context, base);
  for (const step of result) validateTank(step.endState.fuelTankAmounts, step.endState.tankLevel);
  const launchedIndex = result.findIndex(step => step.id === launch.id);
  const launched = result[launchedIndex];
  // The makespan runs from the launch, whose own time already covers any saving that outlasts the flights. Less than
  // a second of it is rounding, not a wait.
  const remaining = visit.makespanSeconds - launched.totalTimeSeconds;
  if (remaining < 1) return { actions: result, initialEgg };
  // The rest of the window is waited out on the set the plan had on, after any swap is undone.
  const tailIndex = launchedIndex + (swap ? 2 : 1);
  const tail = simulate(
    [action('wait_for_time', { totalTimeSeconds: remaining }), ...result.slice(tailIndex)],
    context,
    result[tailIndex - 1].endState,
    tailIndex
  );
  return { actions: [...result.slice(0, tailIndex), ...tail], initialEgg };
}
