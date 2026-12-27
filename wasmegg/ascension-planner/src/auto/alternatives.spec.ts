import { describe, expect, it } from 'vitest';
import {
  alternativeThresholds,
  clothedTE,
  deliveryFirstSet,
  earningsSetOf,
  eligibleAlternatives,
  routeOptions,
  runAlternativeRoute,
  shiftCountOf,
  DELIVERY_FIRST_REFERENCE_TE,
  TWO_C_REFERENCE_TE,
} from './alternatives';
import { layingBehindSeconds } from './deadline';
import { runUntilShift } from './ascension';
import { pickVariant, type VariantResult } from '@/stores/autoPlanner';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { contextAt, startStateAt } from '@/buildTable/cell';
import { hourStart, SEED_HOURS } from '@/buildTable/prefixReuse';
import { getResearchById } from '@/calculations/commonResearch';
import type { Action } from '@/types/actions/meta';

const FLEET = ['vehicle_reliablity', 'excoskeletons', 'traffic_management', 'egg_loading_bots', 'autonomous_vehicles'];

/** The maxed account prestiged as the Research Sale starts. */
function saleStart(te: number) {
  return {
    state: startStateAt(maxedBaseState(), te),
    context: contextAt(maxedContext(), hourStart(SEED_HOURS.sale)),
  };
}

const shiftNames = (actions: Action[]) =>
  actions.flatMap(a => (a.type === 'shift' ? [a.payload.autoShiftName ?? a.payload.toEgg] : []));

const noPause = async () => {};
const never = () => false;

describe('Clothed TE gates', () => {
  it('a maxed player qualifies from each reference TE, not one below', () => {
    const context = maxedContext();
    const keys = (te: number) => eligibleAlternatives(te, context, true).map(a => a.key);
    expect(keys(TWO_C_REFERENCE_TE - 1)).toEqual([]);
    expect(keys(TWO_C_REFERENCE_TE)).toEqual(['twoC']);
    expect(keys(DELIVERY_FIRST_REFERENCE_TE - 1)).toEqual(['twoC']);
    expect(keys(DELIVERY_FIRST_REFERENCE_TE)).toEqual(['twoC', 'deliveryFirst']);
  });

  it('the two-C gate is a maxed earnings set at TE 250', () => {
    const context = maxedContext();
    expect(alternativeThresholds().twoC).toBeCloseTo(clothedTE(earningsSetOf(context, true)!, 250, context, true), 6);
    // The artifacts alone add about 128.7 (oneDayBuilds' cteBonus); colleggtibles and lab add the rest.
    expect(alternativeThresholds().twoC).toBeGreaterThan(250 + 128);
  });

  it('a weaker earnings set needs more TE for the two-C build', () => {
    const context = maxedContext();
    const weak = { ...context, loadoutInputs: { ...context.loadoutInputs!, earnings: context.loadoutInputs!.earnings.slice(0, 2) } };
    expect(eligibleAlternatives(TWO_C_REFERENCE_TE, weak, true).map(a => a.key)).toEqual([]);
  });
});

describe('pickVariant', () => {
  const v = (seconds: number) => ({ summary: { totalDurationSeconds: seconds }, actions: [] }) as unknown as VariantResult;
  it('never picks a shift-saving route unless it is selected', () => {
    const variants = { '1-sale': v(100), twoC: v(50), deliveryFirst: v(40) };
    expect(pickVariant(variants)).toBe(variants['1-sale']);
    expect(pickVariant(variants, 'twoC')).toBe(variants.twoC);
    expect(pickVariant(variants, 'deliveryFirst')).toBe(variants.deliveryFirst);
  });

  it('under an end time picks the highest TE, then the most eggs', () => {
    const at = (endTE: number, curiosity: number) =>
      ({ summary: { totalDurationSeconds: 100, endTE, maxELR: 2, eggsDelivered: { curiosity } }, actions: [] }) as unknown as VariantResult;
    const variants = { '1-sale': at(300, 10), '2-sale': at(300, 30), '3-sale': at(299, 50), twoC: at(301, 60) };
    expect(pickVariant(variants, undefined, true)).toBe(variants['2-sale']);
    expect(layingBehindSeconds(variants['1-sale'].summary, variants['2-sale'].summary)).toBe(10);
    expect(pickVariant(variants, 'twoC', true)).toBe(variants.twoC);
  });
});

describe('delivery-first set', () => {
  it('is the full-research pick: one quantum stone, tachyon in the other ten slots', () => {
    const set = deliveryFirstSet(maxedContext(), true)!;
    const stones = set.flatMap(a => a.stones);
    expect(set.map(a => a.artifactId).sort()).toEqual(
      ['gusset-4-3', 'interstellar-compass-4-3', 'lunar-totem-4-3', 'quantum-metronome-4-3'].sort()
    );
    expect(stones.filter(s => s === 'quantum-stone-4')).toHaveLength(1);
    expect(stones.filter(s => s === 'tachyon-stone-4')).toHaveLength(10);
  });
});

describe('shift-saving routes', () => {
  it('the two-C build skips C2 and K2, with fleet research maxed before C3', async () => {
    const { state, context } = saleStart(330);
    const options = routeOptions('twoC', null)!;
    const pre = runUntilShift(state, { ...context, shiftSaving: options }, 'C3');
    expect(shiftNames(pre.actions)).toEqual(['K1', 'I1', 'R1']);
    for (const id of FLEET) expect(pre.state.researchLevels[id]).toBe(getResearchById(id)!.levels);

    const r = await runAlternativeRoute({ startState: state, context, startTime: context.ascensionStartTime, targetTE: 340, skipTier13: false, id: 't' }, options, noPause, never);
    expect(r).not.toBeNull();
    const names = shiftNames(r!.actions);
    expect(names).not.toContain('C2');
    expect(names).not.toContain('K2');
    expect(names).toContain('H1');
    expect(r!.summary.endTE).toBeGreaterThanOrEqual(340);
  }, 120_000);

  it('the delivery-first build also skips H1 and wears its delivery set from C1', async () => {
    const { state, context } = saleStart(420);
    const set = deliveryFirstSet(context, true)!;
    const options = routeOptions('deliveryFirst', set)!;
    const r = await runAlternativeRoute({ startState: state, context, startTime: context.ascensionStartTime, targetTE: 430, skipTier13: false, id: 't' }, options, noPause, never);
    expect(r).not.toBeNull();
    const names = shiftNames(r!.actions);
    expect(names).not.toContain('H1');
    // K1 I1 R1 C3, then straight to Kindness for K3 (no Humility visit for an H1 swap).
    const eggs = r!.actions.flatMap(a => (a.type === 'shift' ? [a.payload.toEgg] : []));
    expect(eggs.slice(0, 5)).toEqual(['kindness', 'integrity', 'resilience', 'curiosity', 'kindness']);
    const equipped = r!.actions.find(a => a.type === 'update_artifact_set');
    expect(equipped?.type === 'update_artifact_set' && equipped.payload.newLoadout).toEqual(set);
    expect(r!.summary.endTE).toBeGreaterThanOrEqual(430);
  }, 120_000);

  it('saves shifts against the normal build, and stops when cancelled', async () => {
    const { state, context } = saleStart(420);
    const inputs = { startState: state, context, startTime: context.ascensionStartTime, targetTE: 430, skipTier13: false, id: 't' };
    // No options: the normal rotation's fastest build.
    const normal = await runAlternativeRoute(inputs, {}, noPause, never);
    const twoC = await runAlternativeRoute(inputs, routeOptions('twoC', null)!, noPause, never);
    const deliveryFirst = await runAlternativeRoute(inputs, routeOptions('deliveryFirst', deliveryFirstSet(context, true))!, noPause, never);
    // Build-phase shifts (everything before K3). The TE waits after it can differ by a shift either way:
    // here the normal build finishes Humility at H1 and skips H2, which the two-C build still visits.
    const buildShifts = (actions: Action[]) => shiftCountOf(actions.slice(0, actions.findIndex(a => a.type === 'shift' && a.payload.autoShiftName === 'K3')));
    expect(buildShifts(normal!.actions) - buildShifts(twoC!.actions)).toBe(2);
    expect(buildShifts(normal!.actions) - buildShifts(deliveryFirst!.actions)).toBe(3);
    // At TE 420 all three are one-day builds at the same rate, so the routes cost little time.
    expect(twoC!.summary.maxELR).toBeCloseTo(normal!.summary.maxELR, -9);
    expect(twoC!.summary.totalDurationSeconds - normal!.summary.totalDurationSeconds).toBeLessThan(3600);
    const cancelled = await runAlternativeRoute(inputs, routeOptions('twoC', null)!, noPause, () => true);
    expect(cancelled).toBeNull();
  }, 120_000);

  it('runs to an overridden end time, and finds no build when the date is too early', async () => {
    const { state, context } = saleStart(420);
    const start = context.ascensionStartTime;
    const run = (days: number) =>
      runAlternativeRoute(
        { startState: state, context, startTime: start, targetEndTime: start + days * 86400, skipTier13: false, id: 't' },
        routeOptions('twoC', null)!, noPause, never
      );
    const r = await run(20);
    expect(r!.summary.endTime).toBeCloseTo(start + 20 * 86400, 0);
    expect(r!.summary.endTE).toBeGreaterThan(420);
    expect(await run(0.01)).toBeNull();
  }, 120_000);
});
