# Build table: working notes

Last updated 2026-10-18. Context for picking this work back up without re-deriving it.

## What this is

`scripts/buildTable.ts` builds AutoAutoAP's precomputed "instant answer" table from **our** simulator, on a maxed
account, and packs it into the `table.bin` their site loads. One cell per (start TE, Pacific hour of week); each
cell holds the surviving C3 build variants as `BuildParams` `{sales, tier13, waitStart, saleEnd, peakELR,
delivered[5]}`. Durations to any target are arithmetic on a cell (`tailTo` in `cell.ts`), not stored.

- Plan doc (decisions, their format, sources): https://claude.ai/code/artifact/2aa201ca-5c72-4a43-b420-5d4cdd8d4dd0
- AutoAutoAP: github.com/william-egginc/AutoAutoAP, branch **`ascension-chain-search`** (not the default branch),
  read at `e894b7f` (17 Oct 2026). Key files: `PRECOMPUTE.md`, `src/search/precomputedLeg.ts`, `tableBuild.ts`,
  `precomputedTable.ts`, `scripts/precompute.ts`. Wiki page "Tables and the route finder". A scratch clone was at
  `/private/tmp/claude-501/.../scratchpad/ext/AutoAutoAP` (temporary; re-clone if gone).
- Our `k3.ts`, `te-wait.ts`, `te-thresholds.ts` were byte-identical to theirs, so their tail math holds for our cells.

## Files

| File | Role |
|---|---|
| `src/buildTable/cell.ts` | Canonical start state, C1–R1 prefix, C3 variants, H1 + K3 purchases → `BuildParams`; `tailTo` |
| `src/buildTable/prefixReuse.ts` | Which hours reuse a seed's C1–R1 prefix (rule below) |
| `src/buildTable/maxedAccount.ts` | Maxed gear, epic research, colleggtibles, base state |
| `src/buildTable/cell.spec.ts` | `tailTo` = `runAscensionFromC3Variant` for every variant, targets 151–490; reuse schedule |
| `scripts/buildTable.ts` | CLI: `--generate` (worker pool, resumable, `--verify`, `--tes`), `--pack` |
| `vite.buildTable.config.ts` | Bundles the CLI for Node (`pnpm table:build` → `dist-scripts/buildTable.js`) |

```
pnpm table:build
caffeinate -i node dist-scripts/buildTable.js --generate --out out/table-maxed --jobs 7   # default 120–339
node dist-scripts/buildTable.js --pack --table out/table-maxed                            # table.bin + .gz
node dist-scripts/buildTable.js --generate --out out/verify --tes 120,250,339 --verify     # reuse check
```

## Settled decisions

- Deliverable: `table.bin` (+ `.gz`) only. No CSVs.
- Range: 120–339 default (their newest rebuilds stop at 339; above is simulated live on their page). 340–489 is
  cheap if wanted (`--to 489`). Going down to 50 was considered and dropped for now.
- Reference week: Monday 2027-01-11 00:00 Pacific (theirs). Hour 0 = Monday 00:00 PT.
- Start state: TE shared like `distributeTargetTE` from zero, each egg exactly on threshold (theirs).
- Gear (maxed): 7 T4L artifacts. Earnings: lunar totem, puzzle cube, Demeter's necklace, tungsten ankh. Delivery
  (`fixed` mode): quantum metronome, interstellar compass, gusset, lunar totem. 12 of each T4 stone family.
  Max epic research, all colleggtibles at top tier, video doubler **on** (`assumeDoubleEarnings: true`
  since 2026-10-20; tables built before that, e.g. `31b596bb`, had it off), defer-for-earnings off. Recorded as
  `doubleEarnings` in `meta.json` and the packed header.
- `simVersion` stamp = short commit hash; `-dirty` if simulator paths (or `src/buildTable`) are uncommitted.
- `simChange` stamp (2026-11-08) = the newest `SIM_CHANGES` entry the building code had, so "Changes since this table"
  doesn't depend on hashes or dates surviving a squash-merge. Captured at `--generate` (in `meta.json`), not at
  `--pack`. Add a simulator change's `SIM_CHANGES` entry in the same PR, or its tables will list it as missing.
- `colleggtibles` stamp (2026-11-09) = each egg's top-tier multiplier the cells assume, from `customeggs.json`. Chain
  Finder compares it with the page's own list, so an egg the bot adds shows up under "Changes since this table" with
  no hand edit. Tables without the stamp count as built before Copper (`UNSTAMPED_COLLEGGTIBLES`).
- Header gear (2026-10-20, `header.ts` `tableGear`): `earnings`, `delivery` (artifact ids), `deliveryKey` (FNV-1a
  of the sorted delivery ids, for file names / CloudFront paths), `stones` (`quantum-stone-4: 12`, …), and
  `deferForEarnings: true` only in silo mode (absent otherwise). Chain Finder warns on missing keys, unknown keys,
  doubler off, non-maxed earnings or stones, a bad `deliveryKey`, or a `-dirty` stamp (`tableHeaderWarnings`).

## C1–R1 prefix reuse across hours

Three seeds per start TE: Tue 9:00 PT (no event), Fri 9:00 (sale active), Mon 9:00 (boost active). Another hour
reuses its class's seed when no sale/boost start or end falls within **seed prefix length + 4 h**.

- The 4 h lookahead is required. C1–R1 defers a research buy to the sale when the sale starts within the shift's
  budget (`buyResearch` in `shifts/helpers/milestones.ts`); C2 and I1 budgets are 4 h. Without it, TE 150 starts at
  Fri 5:00–7:00 differed (fresh build waited into the sale: 3.5–4 h prefix vs 1.06 h).
- Verified with `--verify` at 29 start TEs from 120 to 489 (every 20th, plus 150, 250, 350, 450, 489), every hour
  built both ways: **zero mismatches**, tier-13 builds included. 141–149 of 168 hours reuse a seed.
- Saves 30–81% of the work depending on TE.

## Start TEs below 120 (2026-11-13)

- The Table Builder takes a lowest start TE of 50–120 (default 120), and can extend a table already built (the
  store's for the picks, or a file) instead of rebuilding it: `src/lib/tableBuilder/extendTable.ts`. Only a table
  with the same delivery set, silo setting, doubler, earnings, stones and reference week, and no `SIM_CHANGES` or
  colleggtible changes since it was built, can be extended; anything else is rebuilt from scratch.
- **Prefix reuse does not hold below 120.** `--verify` on maxed gear: 0 differing cells at TE 110, 1 at 90 (hour 97,
  8 h before the Friday sale, with a 3.9 h seed prefix), 5 at 70, 14 at 50 (Friday 10:00–23:00, prefixes the same
  length as the seed's but different cells). So `REUSE_FROM_TE = 120` in `prefixReuse.ts`: lower TEs build every
  hour fresh. Cost without reuse (today's core-s): ~290 at 110, ~970 at 90, ~2100 at 70, ~1300 at 50; 100–119 is
  ~25 min on 7 workers, 50–119 ~3–4 h.
- A "5-week" practicality floor was tried and dropped: on maxed gear the slowest 3-sale build (start to last sale
  end, hours 0, 24, …, 144) is 2.91 weeks from TE 10 to 120, pinned by the sale calendar; 3.13 at TE 5, 3.31 at TE 1.

## Hab growth below 100 TE (2026-12-24)

- Start TEs below 100 simulate habs filling after each shift (`context.habGrowth`, `src/auto/habGrowth.ts`; `contextAt`
  sets it from the start TE), at the TE the ascension started with: new TE only counts after a prestige. From 100
  up, cells are unchanged (compared at 120 and 200) and the file layout is too.
- Each build carries `fillSeconds` and `filledSeconds`; TABLE_FORMAT.md has the layout and the arithmetic. `tailTo`
  (both versions) matches the simulator within 1 s (`habGrowth.spec.ts`).
- With weaker earnings artifacts, a lower row is read but its habs fill at the player's own TE (`shiftedLookup`).
  The build phase itself still hatches at the row's TE, so it comes out slightly slow, never fast.
- Its `SIM_CHANGES` entry has `belowTE: 100`, so tables from 100 up aren't listed as behind and can still be extended.
- Cost: build time per cell within 8% of before (50, 75, 95 TE). Searching over 50 such rows took 1.9 s against 0.7 s.

## Partial tables (2026-11-14)

- The Table Builder takes a lowest and a highest start TE (50–489 each), e.g. 200–350 for "my TE now to where I'll be
  in a year". A table extends either way later: `tesToBuild` keeps the base's TEs outside the range and fills any gap,
  so the file is always one unbroken `from..to`. With a base, `buildOrder` builds outward from it (above bottom up,
  below top down) so a cancel still saves a run joined to it.
- Chain Finder needs no table above `USEFUL_STOP_MAX` (360): stops above it are never taken, and the last ascension
  runs from the top row to any target (`tailTo`). A shorter table still finds routes to 490, just without the stops
  above its top; `rangeWarnings` in `stores/chainFinder.ts` says so.
- So the Table Builder's default highest start TE is 360 (`TABLE_BUILDER_DEFAULT_TOP` = `USEFUL_STOP_MAX`). Rows above
  it only serve routes that *start* above 360, and per the user no player can pass 360 TE before mid-July 2027. The
  CLI's own default range is unchanged.

## Build speed work (2026-11-02)

Against a table built at `129f5daa`, three single-worker TEs ran concurrently:

| TE | Before | After | Saved |
|---|---|---|---|
| 150 | 106 s | 45 s | 58% |
| 250 | 129 s | 64 s | 51% |
| 320 | 92 s | 48 s | 48% |

- Kept (output identical): one full stone evaluation per solve, then multiply (`getOptimalELRSetFromPool`); walk
  boost transitions in order instead of filtering and sorting per call (`getTimeToSave`, `calculateEarningsForTime`);
  build the boost list once per `rankResearchByELRImpact`, not per candidate.
- Checked on 23 start TEs (3,864 cells and the K3 record, against `LLLL`), plus 150 cells across T4E metronome,
  T4E compass, T2E gusset, silo mode and a short mixed-tier stone pool (against the old code).
- Rejected: 30 ROI search iterations instead of 60. No measurable speedup, and every compared cell changed (`waitStart`
  up to 11%, `peakELR` up to 7%). The cause wasn't investigated, so don't assume the iteration count is only precision.
- Rejected: inferring cells across TEs. In the table, `waitStart` and `delivered` almost never match between adjacent
  TEs, and equal `peakELR` at both ends of a range doesn't guarantee it in between (up to 37% wrong).
- The "Measured" timings below predate this work. A CPU profile inflates runtimes about 3.5×: use it for shares only.

## Measured (M3, 4P + 4E cores, 7 workers)

| Range | Wall time | Source |
|---|---|---|
| 340–489 | 15.8 min | real run of all 150 TEs |
| 120–339 | ~1 h 52 min | real 10% sample (every 10th TE) took 11.2 min, × 10 |
| 120–489 | ~2 h 8 min | sum |

Per-TE cost (core-s): ~320 at 120 falling to ~170 at 180; jumps to ~270 at 190 (tier-13 attempts begin); ~150 by
330; 105–140 at 340–353; drops to ~65 at 354; 20–45 from 400.

Storage: every cell has exactly 3 builds → `table.bin` = 36,288 B per start TE: 8.0 MB (120–339), 13.4 MB
(120–489); gzip ≈ 21% (~3 MB full). jsonl ≈ 116 KB/TE, reports ≈ 29 KB/TE; full output dir ≈ 70 MB.

Their reader (`readTable`, `tailTo`, `sweepTails`, `pacificHourOfWeek`, copied unmodified into a temporary spec)
accepted our file: every cell decoded exactly; 171,360 (build, target) durations matched ours to the bit. Their page
flags any `simVersion` other than its own `SIM_VERSION` (`2026-10-13-lowte-gate`) — expected; they'd need to sync.
Note: `sweepTails(b, top)` starts above where the build's own eggs already are; pass `lowest` to cover every target.

## Status at end of 2026-10-18

- Nothing committed. Uncommitted: `src/buildTable/`, `scripts/buildTable.ts`, `vite.buildTable.config.ts`,
  `.gitignore` (dist-scripts/, out/), `package.json` (`table:build`). Commit before the real run so the stamp is clean.
- `out/timing-high` holds complete 340–489 cells stamped `2da01de4-dirty` (timing run). Other `out/` dirs are tests.
- Full clean run not started.

## Open topic: weaker artifacts and stones (continue here)

Goal: tables for imperfect gear without a ~2 h build per combination.

User's corrections and inputs (2026-10-18):
- **Delivery gear can't be applied after the fact.** C3 buys different research for a different delivery set
  (`simulateSaleEndsBuy` / `simulateFinalSaleGapBuy` take `contextDeliverySource(context)` in `shifts/c3.ts`), so a
  maxed-delivery build re-priced with another set is wrong. Each delivery set needs its own builds.
- **Earnings gear → CTE is fine.** The puzzle cube discounts research only, but habs and vehicles are trivially
  cheap by comparison: treat earnings sets with equal Clothed TE as equivalent. Don't split CTE into two keys.
- **Players run the same gear at different levels.** E.g. A: T4E puzzle cube, rest T4L. B: same with a T4E
  metronome. C: same with a T4E compass. So variants are levels of one fixed structure, not arbitrary sets.
- User's proposed record: "X CTE starting on hour {0–167} with {hashed delivery set} yielded {x} delivery rate at
  {timestamp}" — i.e. key cells by (start CTE, hour, delivery hash) and adjust earnings via CTE without rebuilding.

Design as discussed so far:
1. Key rows by start CTE (TE + earnings-set Clothed TE, `cteFromArtifacts` in `lib/virtue.ts`) instead of TE. A
   player with weaker earnings gear looks up the row at their CTE, rebased onto their egg counts. Player A = maxed
   table, no extra build.
2. Fractional CTE: the simulator rounds TE for the earnings multiplier, but `context.colleggtibleModifiers.earnings`
   is a continuous multiplier, so any CTE can be built exactly without simulator changes.
3. C1–R1 appears independent of the delivery set (delivery inventory is read only in C3 and H1; C1 uses
   lunar/shell, delivery uses quantum/tachyon). If verified, one prefix per (CTE, hour) serves every delivery set.
4. Delivery variants are the real cost: each ≈ a full 120–339 build (~1.5–2 h). Maxed + the three single T4E
   delivery downgrades (metronome, compass, gusset) ≈ 6–8 h.
5. Possibly share rows above ~TE 340 across delivery sets (full research reached; only peakELR differs), which would
   need research levels at K3 stored per build (~1–2 KB). Unverified — must measure.
6. Hash what the optimizer chooses (like AutoAutoAP's gear stamp), not the raw inventory, so equivalent inventories
   share a table.

Proposed experiments, not yet run (~20–30 min):
1. Build cells with a T4E-cube earnings set; compare durations to the CTE-shifted maxed row (via the earnings knob).
2. Confirm C1–R1 is identical for maxed vs downgraded delivery sets.
3. For one T4E delivery downgrade, find from which TE builds match maxed except peakELR.

## One-day builds (2026-11-28)

- A one-day build: a fresh ascension prestiged as the Research Sale starts (Friday 9:00 PT = hour 105) whose
  single-sale build buys everything before the sale ends, so it runs at the delivery set's full rate (its k3
  `peak`) from the next day (`isOneDayBuild` in `lib/chainFinder/routeFinder.ts`, 0.2% tolerance on the rate).
- `scripts/oneDayBuilds.ts` halves 50–489 for the lowest such TE on maxed earnings, for every Table Builder
  delivery set (80), and checks the 3 TEs above it pass. ~17 s a set, ~6 min on 7 workers. Refuses a `-dirty` stamp.

```
pnpm table:build
node dist-scripts/oneDayBuilds.js          # out/table-one-day-builds-te0-0.bin.gz: upload it on the store's page
```

- The table store takes only table files under table names, so the answers are packed into the header
  (`oneDayBuilds`) of a one-row placeholder table, `table-one-day-builds-te0-0.bin.gz` (`buildTable/oneDayPack.ts`).
  No delivery set, no `deliveryKey`, TE 0–0: no catalog lookup picks it as a table.
- **Upload it under its name, typed before picking the file.** With the name box empty, the store's upload page
  (and `POST /upload` without `?name=`) names a file with no `deliveryKey` `maxed.bin.gz`, which would replace the
  maxed table. The store also serves `table-` names only as `table-<name>-te<from>-<to>.bin.gz`, hence `-te0-0`.
- It is stamped like a table (`simChange`, `colleggtibles`). A new or retuned customegg changes the answers
  without any simulator change, so rebuild and upload after either; until then the Chain Finder ignores the
  file (`oneDayStale`) and reads the loaded table instead.

- First run at `6602e1e5`: 301–336 TE, maxed set 319. Weaker delivery sets often need *less*: their full rate is
  shipping-capped lower, so fewer research levels reach it.
- Chain Finder fetches the file on page load (`lib/chainFinder/oneDayBuilds.ts`), adds the player's earnings
  shortfall in Clothed TE against the file's `cteBonus`, and offers it as a "1-day build" target. Without the file,
  or for a set it lacks, it reads the loaded table's Friday 9:00 column instead (the worker's `oneDayRow`).
- Every Chain Finder prestige now has to last at least a week (`MIN_LEG_SECONDS`), except continuing the
  ascension in progress and one ascension straight to the target.
