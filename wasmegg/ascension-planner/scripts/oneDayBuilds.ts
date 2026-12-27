/**
 * The lowest start TE that makes a one-day build, for every delivery set the Table Builder offers:
 * a fresh ascension prestiged as the Research Sale starts (Friday 9:00 Pacific, 11:00 Central), on the
 * maxed account (perfect earnings artifacts, maxed epic research and colleggtibles, video doubler on),
 * whose single-sale build buys every research and vehicle before that sale ends and so runs at the
 * set's full delivery rate (routeFinder.ts `isOneDayBuild`, against the set's k3 peak).
 *
 *   pnpm table:build
 *   node dist-scripts/oneDayBuilds.js [--out out] [--jobs 7] [--sets 3]
 *
 * Writes OUT/table-one-day-builds-te0-0.bin and .bin.gz (the answers packed as a placeholder table,
 * buildTable/oneDayPack.ts, since the table store takes only table files) and a .json copy to read.
 * Upload the .bin.gz on the table store's page as it is named. A player with weaker earnings artifacts
 * needs their Clothed TE shortfall more (the Chain Finder adds it, as it reads the table). Rebuild and
 * upload again after a simulator change or a new or retuned colleggtible: the Chain Finder stops using
 * a file that is behind on either.
 *
 * The lowest TE is found by halving between ONE_DAY_FROM and ONE_DAY_TO, then checked: the TE below it
 * must fail and the few above it pass, or the set is reported as not monotone.
 */
import { fork } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { cteBonusOf, k3Record, runTask } from '@/buildTable/task';
import { maxedContext, MAXED_EARNINGS } from '@/buildTable/maxedAccount';
import { SEED_HOURS } from '@/buildTable/prefixReuse';
import { deliveryKey } from '@/buildTable/header';
import { isOneDayBuild } from '@/lib/chainFinder/routeFinder';
import { LATEST_SIM_CHANGE } from '@/lib/chainFinder/simChanges';
import { currentColleggtibles } from '@/lib/chainFinder/colleggtibleChanges';
import { packOneDayBuilds } from '@/buildTable/oneDayPack';
import { readTable } from '@/lib/chainFinder/table';
import { tableBuilderDeliveryIds } from '@/lib/tableBuilder/deliveryArtifacts';
import { allDeliverySelections } from '@/lib/tableBuilder/existingTable';
import {
  ONE_DAY_FILE,
  ONE_DAY_FROM,
  ONE_DAY_TO,
  readOneDayBuilds,
  type OneDayBuildSet,
  type OneDayBuilds,
} from '@/lib/chainFinder/oneDayBuilds';
import { simVersion } from './simVersion';

function arg(name: string, dflt?: string): string | undefined {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}
const has = (name: string) => process.argv.includes('--' + name);

/** How many TEs above the one found must also pass. */
const CHECK_ABOVE = 3;

/** The lowest one-day TE for one delivery set. */
function solveSet(delivery: string[]): OneDayBuildSet {
  const ctx = maxedContext(delivery);
  const peak = k3Record(ctx).peak;
  const memo = new Map<number, boolean>();
  const oneDay = (te: number) => {
    let hit = memo.get(te);
    if (hit === undefined) {
      hit = runTask({ id: 0, te, h: SEED_HOURS.sale }, ctx).builds.some(b => isOneDayBuild(b, peak));
      memo.set(te, hit);
    }
    return hit;
  };
  const base = { delivery, deliveryKey: deliveryKey(delivery), peak };
  if (!oneDay(ONE_DAY_TO)) return { ...base, te: null };
  let lo = ONE_DAY_FROM;
  let hi = ONE_DAY_TO;
  if (oneDay(lo)) return { ...base, te: lo };
  // oneDay(lo) false, oneDay(hi) true.
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (oneDay(mid)) hi = mid;
    else lo = mid;
  }
  const monotone = Array.from({ length: CHECK_ABOVE }, (_, i) => hi + 1 + i)
    .filter(te => te <= ONE_DAY_TO)
    .every(oneDay);
  return { ...base, te: hi, ...(monotone ? {} : { notMonotone: true }) };
}

// --- Worker side ----------------------------------------------------------------------------------

function workerMain(): void {
  process.on('message', (task: { i: number; delivery: string[] } | { quit: true }) => {
    if ('quit' in task) return process.exit(0);
    process.send!({ i: task.i, set: solveSet(task.delivery) });
  });
  process.send!({ ready: true });
}

// --- Parent side ----------------------------------------------------------------------------------

async function main(): Promise<void> {
  const out = arg('out', 'out')!;
  const jobs = Number(arg('jobs', '7'));
  const limit = arg('sets');
  const deliveries = allDeliverySelections()
    .map(tableBuilderDeliveryIds)
    .slice(0, limit ? Number(limit) : undefined);
  const version = simVersion();
  if (version.endsWith('-dirty') && !has('allow-dirty'))
    throw new Error(`simulator code is uncommitted (${version}): commit first, or pass --allow-dirty for a trial run`);
  console.log(`${deliveries.length} delivery sets on ${jobs} workers, start hour Friday 9:00 Pacific`);

  const results: OneDayBuildSet[] = new Array(deliveries.length);
  let next = 0;
  let done = 0;
  const t0 = Date.now();
  await new Promise<void>((resolve, reject) => {
    const workers = Array.from({ length: Math.min(jobs, deliveries.length) }, () =>
      fork(process.argv[1], ['--worker'])
    );
    const feed = (w: (typeof workers)[number]) => {
      if (next >= deliveries.length) {
        w.send({ quit: true });
        return;
      }
      const i = next++;
      w.send({ i, delivery: deliveries[i] });
    };
    for (const w of workers) {
      w.on('message', (m: { ready: true } | { i: number; set: OneDayBuildSet }) => {
        if ('i' in m) {
          results[m.i] = m.set;
          done++;
          const s = m.set;
          console.log(
            `[${done}/${deliveries.length}] ${s.delivery.slice(0, 3).join(', ')}: ` +
              `${s.te ?? `none by ${ONE_DAY_TO}`}${s.notMonotone ? ' (not monotone above it)' : ''}` +
              ` (${((Date.now() - t0) / 1000).toFixed(0)} s)`
          );
          if (done === deliveries.length) resolve();
        }
        feed(w);
      });
      w.on('error', reject);
      w.on('exit', code => code && reject(new Error(`worker exited ${code}`)));
    }
  });

  const file: OneDayBuilds = {
    version: 1,
    builtAt: new Date().toISOString(),
    simVersion: version,
    simChange: LATEST_SIM_CHANGE,
    startHour: SEED_HOURS.sale,
    earnings: MAXED_EARNINGS,
    cteBonus: cteBonusOf(maxedContext()),
    doubleEarnings: true,
    colleggtibles: currentColleggtibles(),
    sets: results,
  };
  mkdirSync(out, { recursive: true });
  const bin = `${out}/${ONE_DAY_FILE.replace(/\.gz$/, '')}`;
  const packed = packOneDayBuilds(file);
  // Read back as the Chain Finder will: a table, and the same answers in its header.
  readTable(packed.buffer);
  if (JSON.stringify(readOneDayBuilds(packed.buffer)) !== JSON.stringify(file)) throw new Error('the packed file reads back different');
  writeFileSync(bin, packed);
  writeFileSync(`${bin}.gz`, gzipSync(packed, { level: 9 }));
  writeFileSync(bin.replace(/\.bin$/, '.json'), JSON.stringify(file, null, 1) + '\n');
  console.log(`${results.filter(s => s.te !== null).length} of ${results.length} sets make a one-day build by ${ONE_DAY_TO}`);
  console.log(`wrote ${bin}.gz: upload it to the table store as ${ONE_DAY_FILE}`);
}

if (has('worker')) workerMain();
else main().catch(e => (console.error(e), process.exit(1)));
