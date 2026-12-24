/**
 * Table cells with hab growth (start TEs below 100): both tail versions against the simulator, the
 * 11-number table layout, and Chain Finder's farm on its ramp.
 */
import { describe, expect, test } from 'vitest';
import { runAscensionFromC3Variant } from '@/auto/ascension';
import { openSchedule } from '@/lib/availability/schedule';
import { rampAfter, spreadLaying, sweepTails, tailTo as finderTail } from '@/lib/chainFinder/precomputedLeg';
import { readTable, shiftedLookup } from '@/lib/chainFinder/table';
import { priceLeg, waitLaying, type BuildLookup } from '@/lib/chainFinder/routeFinder';
import { fastest, nextState, runStep } from '@/auto/simHarness';
import { habGrowthFor } from '@/auto/habGrowth';
import { rampEggs, rampSeconds } from '@/lib/habRamp';
import { compileTableAvailability, tableAvailabilityOf, withTableAvailability } from './availability';
import {
  buildsFrom,
  canonicalDelivered,
  contextAt,
  prefixAt,
  startStateAt,
  tailTo,
  variantsFrom,
  type BuildParams,
} from './cell';
import { maxedBaseState, maxedContext } from './maxedAccount';
import { checkPacked, packTable } from './pack';
import { hourStart } from './prefixReuse';
import { runTask } from './task';

function cell(te: number, h: number, week?: ReturnType<typeof tableAvailabilityOf>) {
  const ctx = contextAt(withTableAvailability(maxedContext(), week), hourStart(h), te);
  const state = startStateAt(maxedBaseState(), te);
  const prefix = prefixAt(state, ctx);
  const variants = variantsFrom(prefix, ctx, te);
  const builds = buildsFrom(prefix, ctx, te);
  const simulate = (i: number, target: number) =>
    runAscensionFromC3Variant(
      state,
      { actions: [], state: prefix.state, elapsedSeconds: prefix.elapsedSeconds },
      variants[i],
      ctx,
      ctx.ascensionStartTime,
      'asc',
      target
    ).summary;
  return { ctx, builds, simulate };
}

/** Every build and target: the simulator, cell.ts's tail, the finder's tail and its sweep agree. */
function expectAgree(te: number, h: number, targets: number[], week?: ReturnType<typeof tableAvailabilityOf>) {
  const { ctx, builds, simulate } = cell(te, h, week);
  const start = ctx.ascensionStartTime;
  const sched = week && { start, availability: compileTableAvailability(week)! };
  builds.forEach((b, i) => {
    expect(b.fillSeconds).toBeGreaterThan(0);
    const sweep = sweepTails(b, 200, 0, te + 1, sched);
    for (const target of targets) {
      const sim = simulate(i, target);
      const a = tailTo(b, target, sched)!;
      const f = finderTail(b, target, 0, sched)!;
      const label = `${te}→${target} h${h} build ${i}`;
      expect(a.endTE, label).toBe(sim.endTE);
      expect(f.endTE, label).toBe(sim.endTE);
      expect(Math.abs(a.seconds - sim.totalDurationSeconds), label).toBeLessThan(1);
      expect(Math.abs(f.seconds - sim.totalDurationSeconds), label).toBeLessThan(1);
      expect(sweep.seconds[target - sweep.from], label).toBe(f.seconds);
    }
  });
}

describe.concurrent('tails match the simulator while habs fill', () => {
  test('50 TE, Monday', () => expectAgree(50, 0, [51, 53, 57, 65, 80, 100, 150]), 120_000);
  test('70 TE, Friday sale', () => expectAgree(70, 110, [71, 76, 85, 110, 150]), 120_000);
  test('95 TE, midweek', () => expectAgree(95, 62, [96, 101, 130]), 120_000);
  test('60 TE with an availability schedule', () => {
    const s = openSchedule('America/Chicago');
    for (let d = 0; d < 7; d++) for (const h of [22, 23, 0, 1, 2, 3, 4, 5]) s.weekly[d * 24 + h] = 'none';
    expectAgree(60, 30, [61, 66, 80, 110], tableAvailabilityOf(s));
  }, 120_000);
});

function buildsOf(te: number, h: number): BuildParams[] {
  return runTask({ id: 0, te, h }, maxedContext()).builds;
}

const build: BuildParams = {
  sales: 1,
  tier13: false,
  waitStart: 3600,
  saleEnd: 3600,
  peakELR: 4e11,
  delivered: [0, 0, 0, 0, 0],
  fillSeconds: 60_000,
  filledSeconds: 1500,
};
const flat: BuildParams = { ...build, fillSeconds: undefined, filledSeconds: undefined };

describe('table file', () => {
  const header = { version: 1, from: 99, to: 100 } as { version: number; from: number; to: number };

  test('holds the fill only when some build has one, and reads back exactly', () => {
    const { fillSeconds: _f, filledSeconds: _d, ...plain } = build;
    const mixed = [
      { te: 99, h: 0, builds: [build] },
      { te: 100, h: 0, builds: [plain] },
    ];
    const bytes = packTable(header, mixed);
    checkPacked(bytes, mixed);
    const table = readTable(bytes.buffer);
    expect(table.header.fields).toBe(11);
    expect(table.lookup(99, 0)).toEqual([build]);
    expect(table.lookup(100, 0)).toEqual([plain]);

    const old = [{ te: 100, h: 0, builds: [plain] }];
    const nine = readTable(packTable({ ...header, fields: 11 } as typeof header, old).buffer);
    expect(nine.header.fields).toBeUndefined();
    expect(nine.lookup(100, 0)).toEqual([plain]);
  });

  test("weaker earnings artifacts read a lower row, at the player's own hatch rate", () => {
    const table = readTable(packTable(header, [{ te: 99, h: 0, builds: [build] }]).buffer);
    const [b] = shiftedLookup(table, 2)(101, 0)!;
    expect(b.fillSeconds).toBeCloseTo(60_000 / 1.21, 6);
  });
});

test("a two-ascension route ends when the Auto planner's does", () => {
  // The first leg starts below 100 TE and crosses it; the second starts above.
  const lookup: BuildLookup = (te, h) => buildsOf(te, h);
  const start = hourStart(5);
  const first = priceLeg(lookup, 80, start, canonicalDelivered(80), 104)!;
  const second = priceLeg(lookup, first.endTE, first.end, first.delivered, 130)!;

  const base = startStateAt(maxedBaseState(), 80);
  const a = fastest(runStep(base, { ...maxedContext(), habGrowth: habGrowthFor(80) }, start, 80, 104));
  expect(Math.abs(first.end - a.summary.endTime)).toBeLessThan(1);
  const b = fastest(
    runStep(
      nextState(a.summary, base),
      { ...maxedContext(), habGrowth: habGrowthFor(a.summary.endTE) },
      second.start,
      a.summary.endTE,
      130
    )
  );
  expect(Math.abs(second.end - b.summary.endTime)).toBeLessThan(5);
}, 120_000);

describe('a farm that lays on while waiting to prestige', () => {
  test('the ramp and its inverse agree', () => {
    for (const s of [10, 30_000, 60_000, 200_000])
      expect(rampSeconds(rampEggs(s, 4e11, 6e4), 4e11, 6e4)).toBeCloseTo(s, 4);
  });

  test('going on from a stop is the same as planning the whole TE phase to end later', () => {
    const at60 = finderTail(build, 60)!;
    const at70 = finderTail(build, 70)!;
    const laid = spreadLaying(
      at60.delivered,
      build.peakELR,
      at70.seconds - at60.seconds + 1,
      1,
      rampAfter(build, at60.delivered)
    );
    laid.delivered.forEach((d, e) => expect(d / at70.delivered[e]).toBeCloseTo(1, 4));
  });

  test('lays less than with full habs, in a short wait and a long one', () => {
    const farm = { egg: 1, rate: build.peakELR };
    const ramp = rampAfter(build)!;
    for (const seconds of [1800, 200_000]) {
      const total = (d: number[]) => d.reduce((a, b) => a + b, 0);
      const full = total(waitLaying(flat.delivered, farm, 0, seconds).delivered);
      const real = total(waitLaying(build.delivered, { ...farm, ramp }, 0, seconds).delivered);
      expect(real).toBeGreaterThan(0);
      expect(real).toBeLessThan(full);
    }
  });
});
