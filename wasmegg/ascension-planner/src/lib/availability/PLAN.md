# Availability (work/sleep hours and blackout dates): plan

Status: **design agreed**, 2026-11-22. No code yet. Decisions are in §9.
Follow-up (2026-11-30, agreed): `SPLIT.md` moves weekly hours into tables and dates into Chain Finder, and
changes parts of §6–§7.

## 1. The idea

The player says when they are willing to act, and the planners respect it.

- **Weekly hours**: each of the 168 hours of the week (Monday 00:00 first, in the player's time zone) is one of
  three levels:
  - **Available**: any action.
  - **Shifts only**: willing to set an alarm for one quick action (a shift), but not a build session.
  - **Unavailable**: nothing. Asleep, at work, on a plane.
- **Dates**: specific days with their own level (a vacation day, a wedding).

Consumers, in order: Auto Ascension Planner (AAP) first, then Chain Finder and Table Builder.
Everything below is built so the last two can use it without a rewrite.

## 2. What already exists (to reuse, not duplicate)

Chain Finder already has an on/off version of this:

| Piece | Where | What it does today |
|---|---|---|
| `blockedHours: number[]`, `avoidDates: string[]`, `timezone` | `stores/chainFinder.ts` | "no prestige may start" filters |
| `hoursBlocked`, `avoidBlocked`, `localTime` (DST-correct) | `lib/chainFinder/blockedTime.ts` | weekly hours / dates → merged unix spans |
| `Blocked`, `mergeBlocked`, `nextAllowed` | `lib/chainFinder/routeFinder.ts` | span list + "next free moment" |
| `holdArrival` / `prestigeAt` | `routeFinder.ts` | a held prestige keeps laying eggs meanwhile |
| `BlockedHoursPicker.vue`, `AvoidDatesPicker.vue` | `components/chainFinder/` | paintable 7×24 grid, date list |

The new feature generalizes this to three levels and several action classes. Chain Finder's current behavior
becomes one special case (see §7.1).

## 3. Data model

New pure-TS module `src/lib/availability/`. No Vue and no Pinia, worker-safe, plain JSON so it can go into
`SimulationContext` and through `postMessage` to the table-build and continue-build workers.

```ts
/** Ordered: none < shift < all. Stored as 0/1/2 for speed. */
export type Level = 'none' | 'shift' | 'all';

export interface AvailabilitySchedule {
  timezone: string;                 // IANA; read with blockedTime.ts's DST-correct helpers
  weekly: Level[];                  // length 168, Monday 00:00-01:00 local first (WEEK_HOURS)
  dates: Record<string, Level>;     // 'YYYY-MM-DD' → level for that whole local day
}

/** What the simulator queries: the schedule laid out as span lists over a horizon. */
export interface CompiledAvailability {
  from: number; to: number;         // unix seconds covered
  belowAll: Blocked;                // spans where level < all  (build/prestige blocked)
  belowShift: Blocked;              // spans where level < shift (everything blocked)
}
```

Query API (binary search over sorted spans, so it stays cheap inside the simulator's hot loops):

- `levelAt(c, t)`
- `nextAllowed(c, t, cls)`: the first moment ≥ t where action class `cls` may happen (wraps the existing
  `nextAllowed`).
- `allowedSecondsBetween(c, a, b, cls)`: available seconds in [a, b), for "30 min of C1" budgets.
- `advanceAllowed(c, t, seconds, cls)`: the wall time after spending `seconds` of available time from t.
- `lastAllowedBefore(c, t, cls)`: the last buildable moment before a sale ends.

**`undefined` schedule = always available**, with a fast path that never compiles or queries. That keeps every
existing output identical: specs, `table.bin`, `SIM_CHANGES`.

The horizon is compiled lazily and extended on demand. A 490-TE chain can run for years; `hoursBlocked` already
deals with this through `HOURS_HORIZON_DAYS`.

## 4. Action classification

Every action needs a class. This is an exhaustive `Record<ActionType, ActionClass>` so TypeScript makes whoever
adds an action type classify it.

| Class | Needs level | Action types | Notes |
|---|---|---|---|
| **prestige** | all, except the chain's last prestige (ungated) | `start_ascension` | The next step is C1, which needs `all` to do anything. After the last prestige nothing follows, so its timing doesn't matter |
| **build** | all | build-phase `shift`s (§4.1), `buy_vehicle`, `buy_hab`, `buy_research`, `buy_train_car`, `buy_silo`, `launch_missions`, `store_fuel`, `remove_fuel`, standalone `equip_artifact_set` / `update_artifact_set` / `change_artifacts` | AAP emits no missions or fuel actions today; classified anyway for the manual planner |
| **shift** | shift | TE-phase `shift`s (§4.1) | One tap after an alarm |
| **marker** | never gated | `toggle_sale`, `toggle_earnings_boost`, `wait_for_research_sale`, `wait_for_research_sale_end`, `wait_for_earnings_boost`, `wait_for_earnings_boost_end`, `notification`, `modify_bank` (including the defer-for-earnings boost credit) | Calendar or bookkeeping; happens on wall time |
| **wait** | never gated | `wait_for_time`, `wait_for_te`, `wait_for_full_habs`, `wait_for_gems`, `wait_for_missions`, `wait_for_no_earnings` | Time passes |

### 4.1 Shifts: the phase decides the class (decided 2026-11-22)

- **Build phase.** The player shifts right after the last action on one egg and then goes straight on to the next
  egg's actions. "Shifts only" time has no use here, so every build-phase shift is **build** class and needs `all`.
  This covers C1, K1, I1, C2, K2, R1, C3, H1 and the shift into K3 when K3 has purchases. The artifact swaps that
  ride along (C1's earnings set, H1's ELR set) are build class too.
- **TE phase.** The shift after an egg reaches its share (K3 → C4, C4 → I2, …), and into K3 or H1 when nothing is
  left to buy, is **shift** class and needs only `shift`.
- In code, a shift's class comes from whether the shift it leaves or enters still has purchases (before or after
  the build-phase end), not from its action type alone. `classOf(action, phase)` instead of a bare lookup.

The table also gets an `isPlayerAction(type)` helper. *Phase 2:* `IDLE_ACTION_TYPES` in `advanceTime.ts` is
**kept** as it is. It is narrower (it stops at a `notification` or `modify_bank`), and swapping it for
`!isPlayerAction` would change defer-for-earnings credits, i.e. plans with no schedule.

## 5. Simulator rules (AAP)

### 5.1 Purchases wait for an available window

Today: `timeToSave = (price - bank) / earnings`, then wait, then buy. New: the buy happens at
`nextAllowed(c, t + timeToSave, 'build')`. Money keeps accruing during the gap at the flat rate, uncapped. When the player
comes back with a pile of bank, several purchases go at the same instant, which is correct.

The gap becomes a **`wait_for_time` action with `payload.availability`** set (`AvailabilityHold`: what was
held, the level it needed, the blocked stretch, and the date when a date caused it). *Decided during phase 2:*
the plan first proposed a new `wait_for_availability` action type, but the replay engine, executors and
`ActionType` maps live in the shared `lib/planners` (the ENL planner uses them too). A marked `wait_for_time` is
already a no-op wait everywhere, survives export unchanged, and needs only an optional payload field plus a
display branch in the shared `wait_for_time` executor. `isAvailabilityHold` / `countAvailabilityHolds`
(`actions.ts`) find them. The manual planner's import (`stores/actions/io.ts`) no longer folds a hold into the
next purchase.

Where this goes: `advanceTimeFlat` / `advanceTimeWithBoundaries` (`shifts/helpers/advanceTime.ts`) get a "wait
until class X is allowed" sibling, and the buy helpers (`milestones.ts`, `vehicles.ts`, `habs.ts`, `silos.ts`,
`r1.ts`) call it before each purchase. Calendar boundaries (sale/boost toggles) keep being stepped in wall time
inside that wait, exactly as now.

### 5.2 Shift time budgets count available minutes only

The C1 30 min, K1 30 min, R1 1 h, I1 4 h, second-C1 `[30 min, 4 h]` and final-I1 2 d budgets become available
seconds (`allowedSecondsBetween(..., 'build')`), not wall seconds. A C1 that starts at 21:50 before a 22:00
blackout gets 10 minutes before and 20 minutes after.

This needs one audit: every `remainingBudget()` / `timeLimit` / `elapsedSeconds < limit` comparison in
`shifts/*.ts` and `milestones.ts`. They currently mix "elapsed" and "budget" freely, so the change is mechanical
but touches many lines.

### 5.3 Sale-anchored decisions use the last buildable moment

- **C3 / `buildPhaseEnd`** is anchored to the final research sale's end (Sat 09:00 PT). If that falls in a
  blackout, the real deadline for sale-priced buys is `lastAllowedBefore(saleEnd, 'build')`. The "buy until sale
  ends" batches and the K3 "wait out the sale" logic use that deadline.
- **Deferring a research buy to the sale** (`buyResearch` in `milestones.ts`): the deferral target is the first
  buildable moment inside the sale, and it is only worth it if one exists.
- **The 1-sale vs 2-sale choice, openings (CKI/CIK) and C3 variants** need no special code: they are already
  chosen by simulating, so they adapt on their own. This is where most of the feature's value comes from for free.

### 5.3a As built (phase 3)

All of §5 lives in `src/auto/shifts/helpers/availability.ts`, and every function there returns at once
without `context.availability`; the golden spec (`src/auto/golden.spec.ts`) proves plans without a
schedule are byte-identical.

- **Wall budgets** (§5.2): each shift turns its limit into the wall-clock span that many available seconds
  cover from its start (`wallBudget`), once. Every existing `elapsed + wait > limit` check is untouched.
- **Landing check**: a purchase's fit is judged where it would really land, after its hold (`landingDelay`).
  One that would be held past its limit isn't waited for at all.
- **Holds**: research buys hold then price again (a sale may have started or ended); vehicle, hab and silo
  plans hold, then work out later waits from the real bank (`plannedWait`). Build-phase shifts hold before
  shifting (`holdThenShiftIfNeeded`); TE-phase shifts hold on the egg the farm is on, crediting TE
  (`holdTEPhase`), and only when the shift really happens.
- **Sale deadlines** (§5.3): C3's plans are not re-planned around the schedule. Its purchases are held and
  limit-checked at landing, so nothing is bought sale-priced inside a blocked stretch at the sale's end.
  `availability.spec.ts` checks this. A smarter C3 that plans for the cut-off is a possible later change.
- **Prestige** (§5.6): `holdNextPrestige` / `prestigeStartAt` are pure; the generator calls them in phase 4.
- **Classes vs placement**: `ACTION_CLASS` / `classOf` / `levelFor` (`lib/availability/actions.ts`) state the
  rules and drive the hold count and the scenario specs' checks. The simulator doesn't look them up: it
  encodes the same levels where it places each hold (purchases and build-phase shifts 'all', TE-phase
  shifts 'shift', prestige 'all').

### 5.4 Silo cap: ignored (decided 2026-11-22)

Earnings and egg laying keep accruing at the flat rate through blocked time, uncapped, as AAP does today. The
player is assumed to keep their silos refilled even on fully unavailable days. The defer-for-earnings boost
credit stays a system action and is not gated by availability.

### 5.5 TE-wait phase

The TE-earning shifts (K3 after purchases, C4, I2, R2, H2) need only `shift`. When an egg reaches its share
during an unavailable window, the player stays on it and keeps laying eggs on that egg. The per-shift
`distributeTargetTE` / `solveTEDistributionForDeadline` recompute already absorbs that drift, so nothing new is
needed there.

### 5.6 Between ascensions

The next prestige waits for `nextAllowed(end, 'prestige')` (an `all` moment), and the farm keeps laying meanwhile
(extra TE), the same as Chain Finder's `holdArrival`. The chain's last prestige is not held. There is no
"minimum build window" before a prestige: C1's budget counts available minutes only (§5.2), so a prestige just
before a blackout costs wall time but not build time. AAP's chaining (`deriveNextStartState`) currently assumes an instant
prestige. A user-chosen start time in a blocked window gets the same treatment: show "starts at X (first
available)".

`continueBuild` / `runContinueCurrent` (resume mid-ascension) take the same context, so they inherit all of this.

## 6. UI (shared components, AAP first)

- **`AvailabilityEditor.vue`** in `components/availability/` (not under `auto/` or `chainFinder/`):
  - A three-state paint grid: a brush picker (Available / Shifts only / Unavailable), drag to paint.
    Generalizes `BlockedHoursPicker.vue`'s grid and pointer painting.
  - Presets: "Sleep 22:00–06:00", "Work weekdays 9–5", "Clear".
  - A date list with a level per date, "Shifts only" or "Unavailable" (from `AvoidDatesPicker.vue`). The
    stricter of a date's level and the weekly hour wins, so an "Available" date would do nothing and isn't
    offered.
  - Its own time zone selector, defaulting to the planner's.
  - It takes `v-model: AvailabilitySchedule` and reads no store, so AAP, Chain Finder and Table Builder can each
    mount it.
- **`stores/availability.ts`**: one schedule the player sets once, persisted to localStorage. AAP reads it now;
  Chain Finder moves onto it in §7.1. Cloud plan library (`lib/cloud/PLAN.md`): saved plans record the schedule
  they were built with, so a reopened plan explains its waits.
- **AAP inputs**: a collapsible "Availability" section beside `SchedulingInputs.vue`. Off by default, with a
  one-line summary when on ("Sleep 22–06 daily, 2 blackout dates").
- **AAP results**:
  - `wait_for_availability` rows in the action list.
  - Blocked bands on the timeline charts.
  - "Plan adjusted N times for availability", per ascension and for the whole chain. N is the number of
    `wait_for_availability` actions: one per hold, whether a purchase, a shift or a prestige was held. Several
    purchases released together after one blackout count once. It's a count over the action list, with no extra
    simulation. Clicking it could scroll to the first hold.
  - No "time lost" stat in v1 (decided). A player who wants it can run two plans side by side; it can be added
    later.
  - A warning when the schedule makes the plan impossible (no all-level hour in the week).

## 7. Chain Finder and Table Builder (later, but designed for now)

### 7.1 Chain Finder

- Its binary `avoid` spans become `compiled.belowAll` for prestige: the same code path, now from the shared
  schedule.
- Migration: an old `blockedHours` entry becomes a **Shifts only** hour (old meaning: no prestige, everything else
  allowed). Old `avoidDates` become **Unavailable** days.

### 7.2 Table Builder: each player builds their own table

The workflow is the one you described, and most of the plumbing already exists:

1. The player opens Table Builder, enters their weekly schedule (the same `AvailabilityEditor`, prefilled from the
   shared store), picks delivery gear as today, and builds in the browser.
2. The table's header carries the schedule (§7.3).
3. The player saves it as their own table. **This part exists already:** `useCustomTable.ts` loads a table from a
   file or shared link into Chain Finder and keeps it in the cloud library as "Your table: …", with download and
   remove. No new upload path is needed.
4. Chain Finder reads the weekly schedule **from the table's header**, not from the player's settings, so the
   search always agrees with how the cells were built. Dates to avoid are still entered in Chain Finder and applied
   at search time (§7.3, item 5).
5. If the player's current weekly schedule differs from the table's, Chain Finder warns ("this table was built for
   a different schedule; rebuild it in Table Builder") and still searches with the table's schedule.
6. The store's tables stay unrestricted. With a store table and a schedule set, Chain Finder behaves as it does
   today (hold the prestige only) and labels the result approximate. The AAP handoff re-simulates exactly.

One limit to say up front in the UI: a build takes hours in the browser, and a schedule change means a rebuild.
Extending a table to more TEs works only with the same schedule.

### 7.3 What changes inside a table build

The table is one cell per (start TE, **Pacific** hour of week). A weekly schedule is periodic, so the table shape
still works, but:

1. **Cells depend on the schedule.** The header gets an `availability` field: the 168 weekly levels in Pacific
   hours (168 bytes), the time zone they were entered in, and a short hash for file names next to `deliveryKey`.
   No field means unrestricted, so every existing table stays valid. `extendTable` refuses a base table with a
   different hash; `tableHeaderWarnings` learns the field.
2. **Time zones** (decided): the player picks their time zone in Table Builder's schedule editor and paints hours
   in local time. At build time the code maps the week onto Pacific hours at the reference week (Monday
   2027-01-11, PT standard time) and stores both the Pacific levels and the zone. Zones that share US DST rules
   map exactly; others drift ±1 h for part of the year, which is accepted. Chain Finder's mismatch check compares
   in the player's zone, so the player never sees Pacific hours.
3. **Prefix reuse** (`prefixReuse.ts`): an hour may reuse its seed's C1–R1 prefix only if no event boundary *and
   no availability-level change* falls within prefix length + 4 h. Re-run `--verify` with a schedule.
4. **`tailTo` stops being pure arithmetic**: each TE-phase shift becomes `nextAllowed(t, 'shift')` with extra
   eggs laid during the hold. It is still cheap, but it needs the absolute start time and the compiled schedule,
   so the signature changes to `tailTo(p, target, start?, compiled?)`. Chain Finder's own tail math in
   `precomputedLeg.ts` / `routeFinder.ts` gets the same change, fed from the header.
5. **Dates can't be in a table.** Chain Finder applies them at search time the way it does today (hold the
   prestige). That's approximate for a build crossing a blackout date. The AAP handoff
   (`autoPlannerHandoff.ts`) re-simulates exactly, so the final plan is right even when the search was
   approximate.
6. **The last prestige is never held.** `routeFinder.ts` already doesn't hold the arrival at the last stop, which
   matches the AAP rule (§4).

### 7.4 As built (phases 6-7)

- `src/buildTable/availability.ts`: `tableAvailabilityOf` reads the player's week (dates dropped) at the
  reference week into 168 Pacific-hour levels (`'0'`/`'1'`/`'2'`); cells simulate against that Pacific week.
  Header field `availability: { weekly, timezone }`; `availabilityKey` (FNV-1a) names files (`-avail<key>`).
- Prefix reuse with a schedule needs both the hour's and its seed's window (prefix + 4 h) all Available.
  With the PLAN test schedule every seed hour is blocked, so nothing is reused (all 168 hours fresh per
  TE); a nights-only schedule reused 58 of 168 at TE 250 with 0 `--verify` mismatches.
- **Egg order flag.** When H1 does the build wait (no vehicles left for K3), the simulator waits on Humility
  first. Without a schedule the order doesn't change the tail; with one it does (holds lay on whichever egg
  the farm is on). Such builds get `humilityFirst`, packed as +16 in the flags slot, only in scheduled
  tables, so unscheduled `table.bin` files are byte-identical. Readers decode it (`pack.ts`, `table.ts`).
- `cell.ts` `tailTo(p, target, { start, availability })` matches `runAscension` with a schedule
  (`buildTable/availability.spec.ts`). Chain Finder's `precomputedLeg.ts` has its own scheduled path
  (`scheduledTails`), checked against it on 500+ (build, hour, target) cases. Tables without a schedule
  stay on the untouched fast path; the pinned route-finder answers are unchanged.
- **Cost:** a scheduled search runs about 6-7× slower than an unscheduled one (a full 200→490 search: 39 s
  against 5.3 s, measured while 7 cores were busy). `chainSpace.ts`'s pruning bounds still use unscheduled
  sweeps (`fillLegHours`), which is fine as a heuristic but not a strict bound.
- **Holds can make a route sooner.** In the TE phase the farm never stops laying; a held shift only changes
  which egg gets the eggs, and TE costs more eggs the higher an egg goes, so a schedule can end a route a
  little earlier as well as later (measured: -3.6 h on a 4-ascension search).
- Chain Finder warns when the loaded table's week differs from the player's, or when the player has a
  schedule and the table has none (`scheduleWarnings`). Dates still only hold prestiges at search time.

## 8. Phases

| # | Phase | Ends with |
|---|---|---|
| 0 | Settle the §9 questions | This doc updated |
| 1 | `lib/availability`: types, compile, queries, DST tests (spring forward / fall back, a date override over a weekly hour, horizon extension) | Pure module + specs. **Done** |
| 2 | Action classification `Record<ActionType, ActionClass>`, `isPlayerAction`; availability holds as marked `wait_for_time` | Typecheck green, no behavior change. **Done** |
| 3 | Simulator: purchases wait (5.1), budgets in available time (5.2), sale anchoring (5.3), TE-phase shifts (5.5), between ascensions (5.6) | **Golden test: no schedule → byte-identical actions on existing specs**. **Done** (§5.3a) |
| 4 | AAP UI: editor, store, inputs, results display | Usable in AAP. **Done** (screenshots: `out/availability-review/`, taken in Chain Finder, which needs no player) |
| 5 | Chain Finder onto the shared schedule + migration | Old filters keep working. **Done**: its filters were never persisted, so nothing to migrate; the two old pickers are gone |
| 6 | Table Builder: schedule input, schedule-aware cells, header field, prefix reuse, `tailTo` | `--verify` clean with a schedule. **Done** (§7.4) |
| 7 | Chain Finder reads the schedule from a custom table's header; mismatch warning | A custom table round-trips: build → save → search. **Done** (§7.4). Round trip with the overnight table (TE 200–339, Chicago test week, 157 min on 7 cores, 5.1 MB): header `availability` and `simVersion` 09e8cbbc read back, no warning against the same schedule, `tailTo` matches cell.ts on 396 tails, and 250→330 searches in 0.4 s at 160.96 d (160.83 d without the schedule) |

Scenario specs use the standard test account (max epic research and colleggtibles, ≥150 TE, all T4L artifacts)
with "Sleep 22:00–05:00 daily, Shifts only". Check that:

- no build action or build-phase shift lands outside an `all` hour;
- no TE-phase shift lands in an unavailable hour;
- no prestige except the last lands outside an `all` hour;
- C1's available seconds equal 1800;
- a sale ending at 03:00 local gets its last sale-priced buy before 22:00.

## 9. Decisions and open questions

Decided 2026-11-22:

- **Silo cap:** ignored. The player keeps silos refilled even on fully unavailable days (§5.4).
- **Defer-for-earnings:** a system action (§4).
- **Prestige:** needs `all`, except the chain's last prestige, which is ungated. No minimum build window (§4, §5.6).
- **Dates:** the stricter of the date and the weekly hour wins (§6).
- **Shifts:** build-phase shifts need `all`; TE-phase shifts need `shift` (§4.1).
- **Tables:** each player builds their own in Table Builder and loads it into Chain Finder as their custom table
  (§7.2).
- **Levels:** three (Available / Shifts only / Unavailable). No fourth level.
- **Time zones for tables:** the ±1 h drift is fine. Table Builder's schedule editor has a time zone picker, and
  the player paints hours in their own zone. Conversion to the table's Pacific hours happens in code, never shown
  (§7.3).

- **Dates:** one level per whole day. No per-date hour rows, now or later.
- **"Time lost" stat:** skipped. Show "Plan adjusted N times for availability" instead (§6).

No open questions. Next step: phase 1 (§8).

## 10. Execution plan (unattended run)

Branch `availability` off `main`, one commit per phase (more if a phase is big), nothing pushed. Before every
commit: `pnpm vitest run` and `pnpm vue-tsc --noEmit` in this workspace, both green. Each phase is marked done in
§8 in its own commit.

**Stop and wait for the user only if:** a run with no schedule stops being identical and the cause isn't mine; the
code forces a design choice this doc doesn't cover; or a real-game fact can't be checked from code. Anything else
gets a choice that's written down here, and the run continues.

| Phase | Work | Gate |
|---|---|---|
| 0 | Commit this doc on the new branch | — |
| 1 | `src/lib/availability/`: types, compile to spans, queries; move `blockedTime.ts` helpers in (the Chain Finder re-imports them) | Specs: DST both ways, date over weekly hour (stricter wins), horizon extension, week wrap |
| 2 | **Golden spec first**: run `runAscension` / chains on 4–6 scenarios (standard test account, start hours with and without sale/boost) and snapshot the action lists. Then the action groups, `classOf(action, phase)`, `wait_for_availability` end to end | Golden spec passes unchanged |
| 3 | Simulator rules §5.1–5.6 behind `context.availability` | Golden spec unchanged; new scenario specs (§8 list) pass |
| 4 | Shared store + `AvailabilityEditor`, AAP inputs, `wait_for_availability` rows, "Plan adjusted N times", export/import carry the schedule | Typecheck, a component spec for the editor, app driven once and screenshotted for the user's later review |
| 5 | Chain Finder onto the shared schedule, migration of old filters | Existing Chain Finder specs pass |
| 6 | Table Builder + CLI (`--schedule <file.json>`): schedule in cells, header field, prefix reuse rule, `tailTo` | Small verified table (below), then the overnight build |
| 7 | Chain Finder reads the schedule from a custom table's header; mismatch warning | Small table round-trips build → load → search |
| end | Self-review of the whole branch diff; summary for the user (what's done, choices made, anything left) | — |

### Phase 6 tables

Test schedule (`out/schedules/test.json`), America/Chicago: daily 22:00–06:00 **Shifts only**, weekdays
09:00–17:00 **Unavailable**. That exercises both levels and a level change several times a day.

- **Small table first:** `--tes 150,250,350 --verify` with the schedule, 7 jobs. Every hour is built fresh and
  compared with the reused prefix, so any break in the new reuse rule shows up as a mismatch. Must be 0.
  Estimated well under an hour.
- **Background build:** TE **200–339** with the schedule (decided: faster TEs, still exercises the schedule),
  `--jobs 7`, under `caffeinate -i` and `nohup` so it outlives this session, logging to
  `out/table-availability.log`, then `--pack`. **Budget: ~3 h**, for safety. Baseline: the user's full
  unrestricted build takes ~3 h on 7 cores (NOTES.md's older measurement said ~2 h; use the user's number), and
  200–339 is roughly 40% of that work, so ~1.2 h unrestricted; schedule boundaries break prefix reuse for more
  hours, so expect ~2.5–5 h. The small run's per-TE time decides: if 200–339 won't fit in 3 h, build the low end
  first (e.g. 200–289) and record why here. `--generate` is resumable, so the rest can be added later.
- Started after phase 6's code is committed, so the table is stamped with a clean `simVersion`. Phase 7 goes on
  in parallel using the small table.
