import { describe, expect, test } from 'vitest';
import type { Action } from '@/types/actions/meta';
import { runC1 } from '@/auto/shifts/c1';
import { runC2 } from '@/auto/shifts/c2';
import { runC3Variants, c3VariantKey } from '@/auto/shifts/c3';
import { runUntilShift } from '@/auto/ascension';
import type { ShiftResult } from '@/auto/types';
import { startStateAt, contextAt } from '@/buildTable/cell';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { hourStart } from '@/buildTable/prefixReuse';
import { getCommonResearches, getResearchById } from '@/calculations/commonResearch';
import { parseSmartBuyPurchaseCount } from 'lib/planners/actions/notes';
import { groupSmartBuys } from 'lib/planners/actions/smartBuyGroups';
import { isResearchSaleActive } from 'lib/planners/events';
import { instructionLabel, plannedPurchases, researchListPosition, tierInstructionLabel } from './researchInstructions';

// Wed 14:00 PT: no research sale or earnings boost for the next 12 hours.
const QUIET_START = hourStart(2 * 24 + 14);

function c1(te: number, researchInstructions: boolean, start = QUIET_START) {
  const ctx = { ...contextAt(maxedContext(), start), researchInstructions };
  return runC1(startStateAt(maxedBaseState(), te), ctx, 1800);
}

/** The research purchases between waits: one trip each. Waits under a second inside a trip are
 *  float residue from pricing, not time away. */
function trips(actions: Action[]): { at: number; buys: Action[] }[] {
  const out: { at: number; buys: Action[] }[] = [];
  let t = 0;
  let open = false;
  for (const a of actions) {
    if (a.totalTimeSeconds) {
      t += a.totalTimeSeconds;
      if (a.totalTimeSeconds >= 1) open = false;
    }
    if (a.type !== 'buy_research') continue;
    if (!open) out.push({ at: t, buys: [] });
    open = true;
    out[out.length - 1].buys.push(a);
  }
  return out;
}

describe('research instructions (C1)', () => {
  test.each([150, 250, 350])('TE %i: buys what the plan buys, in trips a minute apart', te => {
    const plan = c1(te, false);
    const replay = c1(te, true);

    expect(replay.endState.researchLevels).toEqual(plan.endState.researchLevels);
    // Following it takes longer than the continuous plan, never less.
    expect(replay.elapsedSeconds).toBeGreaterThanOrEqual(plan.elapsedSeconds);

    const list = trips(replay.actions);
    for (let i = 1; i < list.length; i++) {
      expect(list[i].at - list[i - 1].at).toBeGreaterThanOrEqual(60 - 1e-6);
    }
    // Each trip goes one way down the research list.
    for (const trip of list) {
      const positions = trip.buys.map(a => researchListPosition((a.payload as { researchId: string }).researchId));
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
    }
  });

  // A trip's wait followed by a float-residue wait left the real wait as its own row between
  // purchases once loading folded the residue into the purchase (seen at 150 and 250 TE).
  test.each([150, 250, 350])('TE %i: one wait before each trip, never two in a row', te => {
    const replay = c1(te, true);
    const plainWait = (a: Action) =>
      a.type === 'wait_for_time' && !(a.payload as { availability?: unknown }).availability;
    for (let i = 1; i < replay.actions.length; i++) {
      expect(plainWait(replay.actions[i - 1]) && plainWait(replay.actions[i])).toBe(false);
    }
  });

  test('every instruction of 2+ purchases is one group: finished tiers, or one research', () => {
    const replay = c1(250, true);
    const groups = groupSmartBuys(replay.actions).filter(r => r.kind === 'smart_buy');
    expect(groups.length).toBeGreaterThan(5);
    let tierGroups = 0;
    for (const row of groups) {
      if (row.kind !== 'smart_buy') continue;
      const buys = row.group.actions.filter(a => a.type === 'buy_research');
      const payloads = buys.map(a => a.payload as { researchId: string; fromLevel: number; toLevel: number });
      expect(parseSmartBuyPurchaseCount(row.group.note.payload)).toBe(buys.length);
      const message = row.group.note.payload.message;
      if (message.startsWith('Max Tier')) {
        // Every research of those tiers is at max after the group.
        tierGroups++;
        const tiers = payloads.map(p => getResearchById(p.researchId)!.tier);
        const [first, last] = [Math.min(...tiers), Math.max(...tiers)];
        expect(message).toBe(tierInstructionLabel(first, last));
        const levels = buys[buys.length - 1].endState.researchLevels;
        for (const r of getCommonResearches().filter(r => r.tier >= first && r.tier <= last)) {
          expect(levels[r.id] ?? 0).toBe(r.levels);
        }
        continue;
      }
      expect(new Set(payloads.map(p => p.researchId)).size).toBe(1);
      expect(message).toBe(
        instructionLabel(payloads[0].researchId, payloads[0].fromLevel, payloads[payloads.length - 1].toLevel)
      );
    }
    expect(tierGroups).toBeGreaterThan(0);
    // A single purchase has no note.
    const notes = replay.actions.filter(a => a.type === 'notification');
    expect(notes.length).toBe(groups.length);
  });

  test('labels: Max at max level, otherwise from -> to; tiers', () => {
    expect(tierInstructionLabel(2, 2)).toBe('Max Tier 2');
    expect(tierInstructionLabel(1, 3)).toBe('Max Tiers 1-3');
    const boxes = getResearchById('lightweight_boxes')!;
    expect(instructionLabel('lightweight_boxes', 0, 6)).toBe(`${boxes.name} (0 -> 6)`);
    expect(instructionLabel('lightweight_boxes', 6, boxes.levels)).toBe(`Max ${boxes.name}`);
  });

  test('across a research sale: same purchases, and none planned in the sale is bought before it', () => {
    // Start C1 15 minutes before a research sale starts.
    let start = 0;
    for (let h = 0; h < 7 * 24 && !start; h++) {
      const s = hourStart(h);
      if (!isResearchSaleActive(s - 15 * 60) && isResearchSaleActive(s)) start = s - 15 * 60;
    }
    expect(start).toBeGreaterThan(0);
    const plan = c1(250, false, start);
    const replay = c1(250, true, start);
    expect(replay.endState.researchLevels).toEqual(plan.endState.researchLevels);

    const key = (p: { researchId: string; toLevel: number }) => `${p.researchId}:${p.toLevel}`;
    const replayed = new Map(plannedPurchases(replay.actions, start).map(p => [key(p), p.plannedAbsTime]));
    const inSale = plannedPurchases(plan.actions, start).filter(p => isResearchSaleActive(p.plannedAbsTime));
    expect(inSale.length).toBeGreaterThan(0);
    for (const p of inSale) {
      const at = replayed.get(key(p))!;
      expect(isResearchSaleActive(at) || at > p.plannedAbsTime).toBe(true);
    }
  });
});

/** What every replay keeps: the plan's purchases, in trips a minute apart, each trip down the list,
 *  none before the plan made it, and no sooner an end. */
function expectFollowable(plan: ShiftResult, replay: ShiftResult, start: number) {
  expect(replay.endState.researchLevels).toEqual(plan.endState.researchLevels);
  expect(replay.elapsedSeconds).toBeGreaterThanOrEqual(plan.elapsedSeconds - 1e-6);
  const list = trips(replay.actions);
  for (let i = 1; i < list.length; i++) expect(list[i].at - list[i - 1].at).toBeGreaterThanOrEqual(60 - 1e-6);
  for (const trip of list) {
    const positions = trip.buys.map(a => researchListPosition((a.payload as { researchId: string }).researchId));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  }
  const key = (p: { researchId: string; toLevel: number }) => `${p.researchId}:${p.toLevel}`;
  const planned = new Map(plannedPurchases(plan.actions, start).map(p => [key(p), p.plannedAbsTime]));
  for (const p of plannedPurchases(replay.actions, start)) {
    expect(p.plannedAbsTime).toBeGreaterThanOrEqual(planned.get(key(p))! - 1);
  }
}

describe('research instructions (C2, C3)', () => {
  // Tuesday 09:00 PT: C3 rides Friday's sale and the boosts around it.
  const TUESDAY_9 = hourStart(24 + 9);
  const base = contextAt(maxedContext(), TUESDAY_9);
  const on = { ...base, researchInstructions: true };
  const startOf = (state: { lastStepTime?: number }) =>
    base.ascensionStartTime + ((state.lastStepTime || 0) - base.planStartOffset);

  test.each([150, 250, 350])(
    'C2, TE %i',
    te => {
      const pre = runUntilShift(startStateAt(maxedBaseState(), te), base, 'C2');
      expectFollowable(runC2(pre.state, base), runC2(pre.state, on), startOf(pre.state));
    },
    120_000
  );

  test.each([150, 250])(
    'C3, TE %i: every build',
    te => {
      const pre = runUntilShift(startStateAt(maxedBaseState(), te), base, 'C3');
      const plans = runC3Variants(pre.state, base, 3, false).filter(v => !v.impossible);
      const replays = runC3Variants(pre.state, on, 3, false).filter(v => !v.impossible);
      expect(replays.map(c3VariantKey)).toEqual(plans.map(c3VariantKey));
      plans.forEach((v, i) => expectFollowable(v.result, replays[i].result, startOf(pre.state)));
      // Sale and boost waits are still there.
      const types = new Set(replays.flatMap(v => v.result.actions.map(a => a.type)));
      expect(types.has('toggle_sale')).toBe(true);
    },
    300_000
  );
});
