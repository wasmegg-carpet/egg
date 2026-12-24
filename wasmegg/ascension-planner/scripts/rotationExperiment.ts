/**
 * Research experiment: shift-saving build paths against the normal rotation, on the maxed account
 * (oneDayBuilds.ts's), prestiged as the Research Sale starts (Friday 9:00 Pacific).
 *
 *   baseline  C1 K1 I1 C2 K2 R1 C3 H1 K3                 (the normal rotation)
 *   A         C1 K1 I1 R1 C3 H1 K3, C1 maxes fleet + graviton coupling
 *   A-plain   as A, with C1's usual 30-minute budget
 *   B         C1 K1 I1 R1 C3 K3, the delivery set (tachyon stones) worn from C1, no H1
 *   B-quantum as B, with H1's stones (one quantum stone in the metronome)
 *   B-cube    as B, with a T4L puzzle cube in place of the lunar totem
 *
 *   pnpm table:build
 *   node dist-scripts/rotationExperiment.js [--rotations baseline,A,B] [--tes 290:489:5] [--jobs 7]
 *     [--hours 105] [--buy-now] [--out out/rotation-experiment.jsonl]
 *
 * `--hours`: start hours of the reference week (0 = Monday 00:00 Pacific; default 105, Friday 9:00,
 * as the Research Sale starts), as a list or `from:to:step`. `--buy-now` adds the buy-now build
 * columns (`buyNowFastest`); the build itself is now one of `runC3Variants`' (when the 1-sale build
 * reaches full rate), listed with `buyNow` set.
 *
 * Appends one JSON line per (rotation, TE). A one-day build is routeFinder's `isOneDayBuild` against
 * the table's peak (the maxed delivery set at full research), as oneDayBuilds.ts judges it. `ownPeak`
 * (the build's own gear at full research) is recorded too, but never used for the verdict: short of
 * shipping research, H1 swaps in a second quantum stone, whose own ceiling sits below the real peak.
 */
import { fork } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { runUntilShift } from '@/auto/ascension';
import { runC1 } from '@/auto/shifts/c1';
import { createMilestoneShiftHelpers } from '@/auto/shifts/helpers/milestones';
import { isResearchSaleActive } from 'lib/planners/events';
import { k3Record } from '@/buildTable/task';
import { maxedBaseState, maxedContext, MAXED_DELIVERY } from '@/buildTable/maxedAccount';
import { contextAt, k3StateOf, paramsOf, startStateAt, tailTo, variantsFrom, type BuildParams } from '@/buildTable/cell';
import { hourStart, SEED_HOURS } from '@/buildTable/prefixReuse';
import { isOneDayBuild } from '@/lib/chainFinder/routeFinder';
import { getDiscountedResearchPrice, getResearchById, isTierUnlocked } from '@/calculations/commonResearch';
import { computeSnapshot } from 'lib/planners/engine/compute';
import { computeRealisticELR } from 'lib/planners/calculations/realisticELR';
import { calculateArtifactModifiers } from '@/lib/artifacts';
import { getArtifact } from '@/lib/artifacts/data';
import type { EngineState, SimulationContext } from '@/auto/types';
import type { ShiftSavingOptions } from '@/engine/types';
import type { Action } from '@/types/actions/meta';

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}
const has = (name: string) => process.argv.includes('--' + name);

const FLEET_RESEARCH_IDS = ['vehicle_reliablity', 'excoskeletons', 'traffic_management', 'egg_loading_bots', 'autonomous_vehicles'];
const GRAVITON = 'micro_coupling';
const HYPERLOOP_ID = 11;
/**
 * Seconds C1 would need, continuing from where it stopped, to save for the next graviton coupling
 * level outright: its price (sale-discounted while the sale runs) less the bank, at C1's closing
 * earnings rate. No earnings research bought on the way, so an upper bound; null at max.
 */
function nextGravitonSeconds(c1End: EngineState, c1Seconds: number, ctx: SimulationContext): number | null {
  const level = levelOf(c1End, GRAVITON);
  const research = getResearchById(GRAVITON);
  if (!research || level >= research.levels) return null;
  const state: EngineState = { ...c1End, lastStepTime: c1Seconds };
  const helpers = createMilestoneShiftHelpers(state, ctx);
  const price = getDiscountedResearchPrice(research, level, helpers.getModifiers(), isResearchSaleActive(helpers.getAbsTime()));
  const earnings = computeSnapshot(state, ctx, { skipGrowth: true }).offlineEarnings;
  return Math.max(0, price - (state.bankValue || 0)) / earnings;
}

/** TE above the start that "time to target" is measured to. */
const TARGET_TE_GAIN = 10;

/** `ids` with every stone slot holding a T4 tachyon stone. */
function tachyonSet(ids: string[]) {
  return ids.map(artifactId => ({ artifactId, stones: new Array(getArtifact(artifactId)?.slots ?? 0).fill('tachyon-stone-4') }));
}

const ROTATIONS: Record<string, ShiftSavingOptions | undefined> = {
  baseline: undefined,
  A: { skipC2K2: true, c1MaxFleet: true },
  'A-plain': { skipC2K2: true },
  B: { skipC2K2: true, c1MaxFleet: true, skipH1: true, earningsSetOverride: tachyonSet(MAXED_DELIVERY) },
  // B with H1's own pick at TE 400: one quantum stone in the metronome, tachyon everywhere else.
  'B-quantum': {
    skipC2K2: true,
    c1MaxFleet: true,
    skipH1: true,
    earningsSetOverride: tachyonSet(MAXED_DELIVERY).map((slot, i) =>
      i === 0 ? { ...slot, stones: ['quantum-stone-4', ...slot.stones.slice(1)] } : slot
    ),
  },
  'B-cube': {
    skipC2K2: true,
    c1MaxFleet: true,
    skipH1: true,
    earningsSetOverride: tachyonSet(MAXED_DELIVERY.map(id => (id.startsWith('lunar-totem') ? 'puzzle-cube-4-3' : id))),
  },
};

function levelOf(state: EngineState, id: string): number {
  return state.researchLevels[id] || 0;
}
function maxOf(id: string): number {
  return getResearchById(id)?.levels ?? 0;
}
function fleetMaxed(state: EngineState): boolean {
  return FLEET_RESEARCH_IDS.every(id => levelOf(state, id) >= maxOf(id));
}
function shiftsIn(actions: Action[]): string[] {
  return actions.flatMap(a => (a.type === 'shift' ? [a.payload.autoShiftName ?? a.payload.toEgg] : []));
}
function vehiclesOf(state: EngineState) {
  const hyperloops = state.vehicles.filter(v => v.vehicleId === HYPERLOOP_ID);
  return {
    slots: state.vehicles.filter(v => v.vehicleId !== null).length,
    hyperloops: hyperloops.length,
    trainCars: hyperloops.reduce((n, v) => n + v.trainLength, 0),
  };
}

let table: { research: EngineState['researchLevels']; peak: number } | undefined;

/** One rotation at one TE, from start hour `hour` of the reference week. */
function evaluate(rotation: string, te: number, hour: number = SEED_HOURS.sale, buyNow = false) {
  const t0 = Date.now();
  const shiftSaving = ROTATIONS[rotation];
  const base: SimulationContext = { ...maxedContext(), ...(shiftSaving ? { shiftSaving } : {}) };
  const ctx = contextAt(base, hourStart(hour), te);
  table ??= k3Record(maxedContext());
  const start = startStateAt(maxedBaseState(), te);

  // The opening's first C1 on its own (deterministic: the same C1 the opening runs first).
  const c1 = runC1(JSON.parse(JSON.stringify(start)), ctx);
  const pre = runUntilShift(start, ctx, 'C3');
  const atC3 = pre.state as EngineState;
  const prefix = { state: atC3, elapsedSeconds: pre.elapsedSeconds };
  const snapC3 = computeSnapshot(atC3, ctx, { skipGrowth: true });

  // `runC3Variants` adds the buy-now build itself when the 1-sale build reaches full rate.
  const builds = variantsFrom(prefix, ctx, te).map(v => {
    const isBuyNow = v.saleCount === 0;
    const p: BuildParams = paramsOf(prefix, v, ctx);
    const { k3 } = k3StateOf(prefix, v, ctx);
    // The build's own gear at the table's full research: what "full delivery rate" means for it.
    const ownPeak = computeRealisticELR(
      table!.research,
      calculateArtifactModifiers(k3.artifactLoadout),
      ctx.epicResearchLevels,
      ctx.colleggtibleModifiers
    ).effectiveRate;
    const tail = tailTo(p, te + TARGET_TE_GAIN);
    return {
      buyNow: isBuyNow,
      sales: p.sales,
      tier13: p.tier13,
      c3Seconds: v.result.elapsedSeconds,
      waitStart: p.waitStart,
      saleEnd: p.saleEnd,
      slack: p.saleEnd - p.waitStart,
      peakELR: p.peakELR,
      ownPeak,
      peakShare: p.peakELR / table!.peak,
      oneDay: isOneDayBuild(p, table!.peak),
      gravitonAtK3: levelOf(k3, GRAVITON),
      secondsToTarget: tail?.seconds ?? null,
      c3Shifts: shiftsIn(v.result.actions),
    };
  });

  const oneDay = builds.filter(b => b.oneDay).sort((a, b) => a.waitStart - b.waitStart)[0] ?? null;
  const fastestOf = (list: typeof builds) =>
    list.filter(b => b.secondsToTarget !== null).sort((a, b) => a.secondsToTarget! - b.secondsToTarget!)[0] ?? null;
  const fastest = fastestOf(builds.filter(b => !b.buyNow));
  return {
    rotation,
    te,
    hour,
    ...(buyNow ? { buyNowFastest: fastestOf(builds.filter(b => b.buyNow)) } : {}),
    oneDay: !!oneDay,
    c1: {
      seconds: c1.elapsedSeconds,
      graviton: levelOf(c1.endState, GRAVITON),
      gravitonMax: maxOf(GRAVITON),
      nextGravitonSeconds: nextGravitonSeconds(c1.endState, c1.elapsedSeconds, ctx),
      fleetMaxed: fleetMaxed(c1.endState),
      tier12: isTierUnlocked(c1.endState.researchLevels, 12),
    },
    atC3: {
      seconds: pre.elapsedSeconds,
      shifts: shiftsIn(pre.actions),
      graviton: levelOf(atC3, GRAVITON),
      fleetMaxed: fleetMaxed(atC3),
      tier12: isTierUnlocked(atC3.researchLevels, 12),
      vehicles: vehiclesOf(atC3),
      offlineEarnings: snapC3.offlineEarnings,
    },
    best: oneDay,
    fastest,
    builds,
    ms: Date.now() - t0,
  };
}

/** "290:489:5" or "300,310,320". */
function parseTEs(spec: string): number[] {
  if (spec.includes(':')) {
    const [a, b, step] = spec.split(':').map(Number);
    const out: number[] = [];
    for (let te = a; te <= b; te += step || 1) out.push(te);
    if (out[out.length - 1] !== b) out.push(b);
    return out;
  }
  return spec.split(',').map(Number);
}

// --- Worker side ----------------------------------------------------------------------------------

function workerMain(): void {
  process.on('message', (task: { rotation: string; te: number; hour: number; buyNow: boolean } | { quit: true }) => {
    if ('quit' in task) return process.exit(0);
    try {
      process.send!({ result: evaluate(task.rotation, task.te, task.hour, task.buyNow) });
    } catch (e) {
      process.send!({ error: { rotation: task.rotation, te: task.te, message: String((e as Error)?.stack ?? e) } });
    }
  });
  process.send!({ ready: true });
}

// --- Parent side ----------------------------------------------------------------------------------

async function main(): Promise<void> {
  const out = arg('out', 'out/rotation-experiment.jsonl')!;
  const jobs = Number(arg('jobs', '7'));
  const rotations = arg('rotations', 'baseline,A,B')!.split(',');
  for (const r of rotations) if (!(r in ROTATIONS)) throw new Error(`unknown rotation ${r}`);
  const tes = parseTEs(arg('tes', '290:489:5')!);
  const hours = parseTEs(arg('hours', String(SEED_HOURS.sale))!);
  const buyNow = has('buy-now');
  const tasks = rotations.flatMap(rotation => hours.flatMap(hour => tes.map(te => ({ rotation, te, hour, buyNow }))));
  mkdirSync(dirname(out), { recursive: true });
  console.log(`${tasks.length} runs (${rotations.join(', ')} × ${tes.length} TEs) on ${jobs} workers -> ${out}`);

  let next = 0;
  let done = 0;
  const t0 = Date.now();
  await new Promise<void>((resolve, reject) => {
    const workers = Array.from({ length: Math.min(jobs, tasks.length) }, () => fork(process.argv[1], ['--worker']));
    const feed = (w: (typeof workers)[number]) => {
      if (next >= tasks.length) return void w.send({ quit: true });
      w.send(tasks[next++]);
    };
    for (const w of workers) {
      w.on('message', (m: { ready: true } | { result: ReturnType<typeof evaluate> } | { error: Record<string, unknown> }) => {
        if ('result' in m || 'error' in m) {
          done++;
          const line = 'result' in m ? m.result : { failed: true, ...m.error };
          appendFileSync(out, JSON.stringify(line) + '\n');
          if ('result' in m) {
            const r = m.result;
            console.log(
              `[${done}/${tasks.length}] ${r.rotation} h${r.hour} TE ${r.te}: ${r.oneDay ? 'ONE-DAY' : 'no'}` +
                (r.buyNowFastest && r.fastest
                  ? ` buy-now ${((r.fastest.secondsToTarget! - r.buyNowFastest.secondsToTarget!) / 3600).toFixed(1)} h faster, built ${(r.buyNowFastest.waitStart / 3600).toFixed(1)} h`
                  : '') +
                (r.best ? ` slack ${(r.best.slack / 3600).toFixed(2)} h` : '') +
                ` c1 ${(r.c1.seconds / 60).toFixed(0)} min grav ${r.c1.graviton}/${r.c1.gravitonMax}` +
                (r.c1.nextGravitonSeconds === null ? '' : ` next ${(r.c1.nextGravitonSeconds / 60).toFixed(0)} min`) +
                ` (${(r.ms / 1000).toFixed(0)} s, ${((Date.now() - t0) / 1000).toFixed(0)} s total)`
            );
          } else console.log(`[${done}/${tasks.length}] FAILED ${m.error.rotation} TE ${m.error.te}: ${m.error.message}`);
          if (done === tasks.length) resolve();
        }
        feed(w);
      });
      w.on('error', reject);
      w.on('exit', code => code && reject(new Error(`worker exited ${code}`)));
    }
  });
}

if (has('worker')) workerMain();
else main().catch(e => (console.error(e), process.exit(1)));
