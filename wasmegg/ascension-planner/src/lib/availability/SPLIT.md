# Availability, split: hours in tables, dates in Chain Finder

Status: **built**, 2026-11-30 (phases A–G on the `availability` branch; notes under §11 "As built"). Builds on `PLAN.md` (phases 1–7, all done) and changes
some of its decisions (§9 below).

## 1. The problem

Chain Finder has one calendar (weekly hours and dates), but it can only use part of it:

- **Build and post-build shift timing come from the table.** A table holds every build at every Pacific hour
  of a reference week, simulated against the schedule in its header (or "always available" for store tables).
  The player's own weekly hours can't change a build that is already in the table.
- **The player's calendar only stops a prestige from starting** (`blockedSpans` → `avoid` → `prestigeAt`).
- **A blackout date only stops the start.** A build begun the night before runs into the date as if the
  player were available.
- **A held prestige puts all the wait on one egg** (`holdArrival` → `laidOn`). The AAP hand-off sends that wait as
  an end-time override, and AAP then spreads it across eggs (`targetEndTime` → `solveTEDistributionForDeadline`).
  So Chain Finder underestimates TE on routes with waits, and AAP shows a different number.
- Whenever the calendar and the table disagree, the page shows "This table's header isn't what this page expects".

## 2. Decisions (agreed 2026-11-30)

1. **Hours are set in Table Builder, dates in Chain Finder.** Table Builder edits the weekly hours only. Chain
   Finder edits dates only, and shows the loaded table's week read-only. AAP keeps the full editor, unchanged.
2. **A player who wants their hours respected builds their own table.** Store tables mean "always available":
   Chain Finder doesn't apply the player's weekly hours to them, not even to prestiges.
3. **Up to 5 custom tables per cloud library** (was 1).
4. **"Open in AAP" overwrites the shared schedule** with the table's week plus Chain Finder's dates.
5. **Dates are checked per build option.** A build option is rejected when its build window touches a date that
   isn't fully Available ("Shifts only" or "Unavailable").
6. **A prestige waits until a build fits**, rather than the route being dropped.
7. **The wait is spread across eggs**, cheapest next TE first, as AAP does for an end-time override.
8. **Dates hold post-build shifts as AAP does**: "Unavailable" holds them, "Shifts only" doesn't.

## 3. Where each part is set

| Page | Weekly hours | Dates |
|---|---|---|
| Table Builder | Edit (goes into the table's header) | Hidden; a note says Chain Finder applies them |
| Chain Finder | Read-only: the loaded table's week, in the player's zone | Edit |
| AAP | Edit | Edit |

- **One store, unchanged in shape.** `stores/availability.ts` keeps one `AvailabilitySchedule`. Table Builder
  writes `weekly`, Chain Finder writes `dates`, AAP writes both. Editing in one place still pre-fills the others.
- **`AvailabilityEditor.vue` gets a `mode` prop**: `'full'` (AAP), `'hours'` (Table Builder), `'dates'`
  (Chain Finder), and a read-only week grid for Chain Finder. It still reads no store.
- **Chain Finder's read-only week:** a store table shows one line ("Store table: assumes you're always available.
  Build your own in Table Builder for your hours.") instead of a grid. A custom table shows its week converted
  from Pacific to the player's zone (header `availability.timezone`; the ±1 h drift for zones outside US daylight
  saving is already accepted in `PLAN.md` §9).
- **The mismatch warning goes.** `scheduleWarnings` and its `headerWarnings` entry are removed, since Chain Finder
  no longer compares the player's week with the table's. `tableHeaderWarnings` stays for the other header checks.
- **Filters copy** in `ChainFinderFilters.vue` is rewritten to say what dates do (§5, §6).

## 4. Several custom tables

`lib/cloud` is shared code outside this workspace, but this workspace imports it, so `.claude/CLAUDE.md` allows
changing it.

- `LibraryIndex.customTable?: CustomTableEntry | null` becomes `customTables: CustomTableEntry[]`, at most 5.
  When the index is read, an old single entry moves into the list. Objects are already stored and cached by id
  (`device.ts`), so the stored files don't change.
- Room: tables are ~3–5 MB gzipped, under the 5 MB per-file cap. 5 tables take ~17–25 MB of the 50 MB library
  quota.
- `saveTable` adds a table; when 5 are already saved it refuses, and the UI asks which one to replace. `deleteTable(id)`
  and `loadTable(id)` take an id. Touch and expiry cover every entry.
- **Chain Finder table picker** replaces today's "default or your table" choice: the store tables (picked by
  delivery gear, as now) plus each custom table by name, TE range, gear and a short week summary. The last
  choice is remembered (`useCustomTable` already keeps a preference in localStorage).
- **Importing a shared table** offers "Add to your tables" (or "Replace one…" when full) instead of "Replace".
- `lib/cloud/PLAN.md` phase 6 recorded "one table per library"; that line gets a pointer here.

## 5. Builds and blackout dates

**The build window.** For a build option `b` started at prestige time `at`, the window is `[at, at + b.waitStart)`.
`waitStart` (`buildTable/cell.ts:61`) is the time from prestige until the build and K3's purchases are done. It
is real elapsed time, including any holds the table's own week added. (The wait from `waitStart` to `saleEnd` is
passive and isn't checked.)

**The rule.** `b` is allowed at `at` when the window touches no span of the dates' `belowAll` (any date that isn't
Available). Each build option is checked separately: a short build can fit before a date when a long one can't.

**Where a prestige can start.** The first whole hour `h ≥ ready` where:

1. the table's week allows a prestige at `h` (level `all`; see Q2), and
2. at least one build option at `(TE, h)` passes the rule.

This replaces `prestigeAt(t, avoid)`. The old `avoid` came from the player's weekly hours (dropped, decision 2)
and their dates (now covered by the rule, because the window starts at the prestige). Hours are scanned forward
with a bound: a blackout longer than the bound (say 60 days) ends the route, with a note in the result.

**Then the leg uses only the options that fit at `h`**, priced as today (`bestTailTo` / `sweepTails` over the
passing options).

**Unchanged:**
- **The last prestige** is never checked: its build isn't part of the route (as in AAP).
- **Continuing the current ascension** isn't affected (its build has already started).

Cost: one span lookup per (build option, candidate hour). Small next to pricing a tail.

## 6. Spreading a wait across eggs

When a prestige waits (for dates, the table's week, or "Wait for eggs"), the leg before it no longer stops at its
target and then lays on one egg. It ends at the prestige time `T` instead, and the time is spread across eggs.

- **New pricing, "most TE by time T".** Given a build option and an end time, find the highest total TE whose
  tail finishes by `T`, then spend the rest of the time on the next egg in line, which ends part-way to its next
  TE. The order is `greedyOrder` (cheapest next TE first), which `tailTo` already uses and which matches AAP's
  `solveTEDistributionForDeadline`, so the two agree.
- **Implementation:** the inverse of `sweepTails`. The sweep already pairs each target with its finish time, so
  "by time T" is a search over that pairing plus one partial wait. A scheduled tail (§7) uses the same idea on
  `scheduledTails`.
- **`holdArrival` / `laidOn`** remain only for time when the farm can't be moved: an Unavailable stretch, when
  nobody is there to shift. That is §7's shift hold, not a prestige wait.
- **Route stops change meaning.** A held leg arrives at more TE than its target, with eggs spread. The arrival
  carries the real `delivered` array into the next leg (`rebase`), as now.
- **"Wait for eggs"** (whole extra hours chosen by the search) is priced the same way, so it should find more.
- **The AAP hand-off is unchanged** (it already sends end-time overrides), and its numbers should now match
  Chain Finder's. A spec checks that.

## 7. Dates holding post-build shifts

Chain Finder already holds post-build shifts against a schedule (`TailSchedule` → `scheduledTails`; a shift waits
for `nextAllowedAt(…, 'shift')`, `precomputedLeg.ts:422`). Today it is fed only the table's week.

- **Feed it the table's week and the dates.** The table's week is Pacific and the dates are in the player's zone, so
  they are laid out separately and merged. `belowShift` is the union of the week's Unavailable hours and the
  Unavailable dates. A small helper beside `compileTableAvailability` builds it.
- **Matches AAP:** an "Unavailable" date holds a shift until it ends (the farm keeps laying on the current
  egg). A "Shifts only" date doesn't hold shifts. Builds touching either are already rejected (§5).
- **Speed.** The scheduled path is ~6–7× slower (`PLAN.md` §7.4). A store table with a few dates must not move
  the whole search onto it. A leg uses the scheduled path only when its tail can reach an Unavailable date (or
  the table has a week); otherwise it stays on the fast path, whose answers stay bit-identical.

## 8. Hand-off to AAP

`routeToHandoff` stays as it is. Before opening the AAP tab, Chain Finder writes the shared store:

- `weekly`: the loaded table's week converted to the player's zone, or all Available for a store table.
- `dates`: Chain Finder's dates, both levels.
- `enabled: true` when either restricts anything.

AAP then re-simulates exactly, as now. The button's tooltip or a one-line note says it replaces the AAP schedule.
That matters for a store table, where any hours painted in AAP become "always available".

## 9. What this changes in `PLAN.md`

- §6: the editor is no longer mounted whole in all three places (§3 here).
- §7.1: Chain Finder's `avoid` no longer comes from the player's weekly hours.
- §7.2 item 5: no mismatch warning; the table's week is the only week Chain Finder knows.
- §7.2 item 6: store tables no longer hold prestiges for the player's hours (decision 2).
- §7.3 item 5: dates are no longer "hold the prestige only"; builds and shifts are checked (§5, §7).

`PLAN.md` gets a one-line pointer to this file at the top.

## 10. Questions (all settled 2026-11-30)

- **Q1. Should AAP's own holds be spread too?** When AAP holds a prestige for its schedule (`holdNextPrestige`), it
  still lays the wait on one egg. Doing as §6 does would mean re-running that ascension with `targetEndTime` set to
  the allowed start. That keeps Chain Finder and AAP agreeing when a plan is made in AAP directly. **Decided: yes**, as
  the last phase (G).
- **Q2. Prestige hours in a scheduled table's week. Settled: condition 1 is needed.** A cell at an hour that isn't
  Available is still built with the prestige at that hour; only the build's purchases wait for Available time
  (`cell.ts` runs the simulator with the table's schedule; nothing holds the prestige itself). Today that gap is
  covered only because the player's own week feeds `avoid`. With that gone (decision 2), §5 must check the
  table's week itself.
- **Q3. The "Respect my schedule" toggle in Chain Finder** now means "apply my dates". **Decided:** keep the store's
  `enabled` flag and just relabel it.
- **Q4. Past dates** stay in the store and do nothing. **Decided:** hide them in the editor and leave them in the store.

## 11. Phases

Baseline before phase A: `humilityMissionsStage.spec.ts` › "previews a shorter launch on the earnings set" already
fails on this branch (a ratio of exactly 0.5 against 1; outside this work). The gate is "no new failures".

Branch off the current `availability` branch, one commit per phase, nothing pushed. Gate for every phase:
`pnpm vitest run` and `pnpm vue-tsc --noEmit` green. **Answers with no dates and a store table must stay
identical** (the pinned route-finder specs).

| # | Work | Gate |
|---|---|---|
| A | Several custom tables: `lib/cloud` index list + migration, `saveTable`/`loadTable`/`deleteTable` by id, Chain Finder picker, import flow | Library specs (migration, cap of 5); picker driven in the browser  **Done.** |
| B | Editor modes and page split (§3); remove `scheduleWarnings`; read-only week in the player's zone | Component spec for each mode; Chain Finder shows a custom table's week correctly in a non-Pacific zone  **Done.** |
| C | Build windows vs dates, per build option; prestige waits until a build fits (§5) | Specs: build crossing a date rejected, short option passes where long fails, last prestige unchecked, bound reached  **Done.** |
| D | "Most TE by time T" pricing; held legs use it (§6) | Specs: spread beats single-egg on a long hold; matches `solveTEDistributionForDeadline` on the same inputs  **Done.** |
| E | Dates in the shift hold, merged schedule, fast-path guard (§7) | Specs: Unavailable date holds a shift, Shifts-only doesn't; no-date answers bit-identical  **Done.** |
| F | Hand-off writes the shared store (§8) | A route with a custom table and two dates opens in AAP with the same schedule, and the TE at each prestige matches  **Done** (TE match not checked: see below). |
| G | (Q1) AAP's own holds spread across eggs | Golden spec with no schedule unchanged; scenario spec for a held prestige  **Done.** |

### As built

- **A.** `LibraryIndex.customTables` (read through `customTablesOf`, which also takes an old single
  `customTable`; writes drop that field). `saveTable(bytes, meta, replaceId?)` refuses a sixth with
  `quota_exceeded`; replacing keeps the table's place. Entries carry the header's `availability`. Local copies
  are keyed `<marker>/<table id>` in the same IndexedDB store (no version bump; old copies are just never read).
  Chain Finder: `chainFinderTable` pref (`'default'`, an id, or `''` = newest; the old `'0'` reads as default),
  a chip per table ("your week" tag for scheduled ones), download / share / remove act on the table in use,
  `TableChoice.vue` picks the one to replace (oldest first) when saving or importing with 5 saved. Driven in the
  browser against a local `wrangler dev` worker with a stubbed Egg Inc API: save ×5, replace, reload keeps the
  choice, remove falls back to the newest (`out/split-review/A*.jpg`).
- **B.** `AvailabilityEditor` takes `mode` (`full` / `hours` / `dates`) and `readonly`; past date runs are hidden
  (kept in the store). `weekOfTable` / `scheduleOfTableIn` read a table's Pacific week back in any zone (exact in
  the painted zone; spec'd for Chicago and London). Chain Finder's filters: "Your week" (read-only, from the
  loaded table, or a line saying it assumes always available) and "Dates" ("Apply my dates" = the store's
  `enabled`). Table Builder edits hours only. `scheduleWarnings` is gone. The search's `avoid` is now the table's
  week plus the player's dates (`blockedSpans(table, dates, from)`); the player's own weekly hours no longer reach
  Chain Finder. No component spec: the workspace has no Vue test utilities, so the modes were checked in the
  browser instead (`out/split-review/B*.jpg`).
- **C.** `FindOptions.dates` (the player's non-Available dates as spans, `datesBlocked` in the store) next to
  `avoid` (table week + dates). `buildFits(b, at, dates)`: `[at, at + waitStart)` touches no date.
  `prestigeWithBuilds` is the one place a prestige hour and its builds are chosen (`legsFrom`, `priceLeg`,
  `firstLegOptions`, so the search, the polish/waits pass and Chain comparison all agree): the first whole hour
  past `avoid` where some build fits, stepping an hour at a time and giving up after `MAX_DATE_WAIT` (60 days:
  the route just doesn't continue from there; no note in the result). Late starts inside the sale are filtered
  the same way. "The last prestige is never checked" turned out not to apply: a route ends at its last stop,
  with no prestige after it, so every leg's build is part of the route and is checked. Every pinned answer is
  unchanged (no dates = the old code path exactly).
- **D.** Simpler than planned: no inverse sweep. `spreadLaying` (precomputedLeg.ts) goes on from the stop's
  counts in `greedyOrder`'s order (cheapest next TE first, same ties). Each egg's next TE costs more eggs than
  its last, so that sequence extends exactly: spreading the extra time from the stop equals re-planning the
  whole TE phase to end at the prestige (spec: two parts = one; same whole TEs and partial egg as
  `solveTEDistributionForDeadline` at 3, 17 and 60 days). `waitLaying` uses it for any wait past the next whole
  hour (holds for the week or dates, waits for eggs, waiting for a build to fit); the round-up to the next
  hour stays on the farm's egg, so routes with no wait are unchanged, and in fact no pinned answer moved. Two
  tests that asserted one-egg crediting now check the spread. Limit: the spread assumes the player can shift
  whenever the plan needs, even during the table's Unavailable hours inside a long wait; the error is at most
  one egg's share of that stretch.
- **E.** `CompiledAvailability.overlay` (dates in their own zone over a schedule in another; `ensureCovers`
  keeps them as it grows) and `weekOpen`. `compileTableAvailability(t, from, dates?)` takes the player's
  Unavailable dates (`unavailableDates` in the store; Shifts-only dates don't hold shifts, so they're left
  out). With a week-less (store) table, `tailTo` / `sweepTails` use the plain tail unless it reaches an
  Unavailable stretch (`datesMiss`), and `datesSweep` works the scheduled tail out only for the targets that
  do, so answers with no dates in reach are the old ones bit for bit. Cost: a 10-day vacation four months into
  a 6-ascension search took ~2.5 s against ~0.7 s plain, because most tails really cross it; searches without
  dates are unchanged.
- **F.** The answer records the table's week (`InstantAnswer.tableWeek`); `handoffSchedule` (spec'd) sets the
  shared schedule's week to it in the player's zone (all Available for a store table), keeps the player's dates,
  and turns it on when the dates were applied or the week restricts. `useAutoPlannerHandoff` does it before
  either "Open in AAP" button opens the route; the button's note says so. Result wording now says builds wait
  for "your week and dates". In the browser (local cloud, test EID): searched 200→280 on the scheduled table
  with one Unavailable date, opened in AAP: the Auto planner shows "Shifts only 10 PM–6 AM daily · Unavailable
  9 AM–5 PM weekdays · 1 date". **Not checked:** that the Auto planner's TE at each prestige matches the route,
  since the test EID has no backup for it to generate from; that needs a real account.
- **G.** `holdNextPrestige` spreads the held time with `solveTEDistributionForDeadline` (whole TEs to
  thresholds, the remainder on the next egg in line) instead of laying it all on the last shift's egg. No
  re-run of the ascension was needed (the same argument as D). Spec: two Unavailable days hold a prestige;
  every egg laid, more than one egg gains, and the counts match Chain Finder's `spreadLaying` from the same
  start. The golden spec (no schedule) is unchanged.
- **Review fix.** The shared store turns itself on when its schedule changes to a restricting one, which
  would have switched on dates the search hadn't applied. `useAutoPlannerHandoff` now sets the schedule, lets
  that watcher run, then sets `enabled`, and opens the tab after the store has saved.
