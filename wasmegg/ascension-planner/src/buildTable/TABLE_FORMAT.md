# Precomputed table format (`table.bin`) — buy-now builds

For anyone (or any agent) reading the Chain Finder's precomputed build tables. This describes the file
as written by `src/buildTable/pack.ts` and read by `src/lib/chainFinder/table.ts`, and what changed
when the **buy-now build** was added. Tables written before the change follow the same layout, so a
reader that handles this document handles both.

## Layout (unchanged)

All numbers are little-endian.

1. `uint32` header length `n`.
2. `n` bytes of UTF-8 JSON: the header (`TableHeader` in `table.ts`). Readers need `from`, `to` and
   `slots`; the rest describes how the table was built (gear, simulator version, peak rate, ...).
3. Zero padding up to the next multiple of 8 bytes.
4. The body: `float64` values, `(to - from + 1) × 168 × slots × 9` of them (`× 11` when the header has
   `fields: 11`: see "Hab growth" below).

The body is indexed by start TE, then hour, then slot:

```
cell index   = (te - from) * 168 + hour        // hour 0 = Monday 00:00 Pacific of the reference week
slot offset  = (cell index * slots + i) * 9    // i in 0 .. slots-1
```

Each slot is 9 numbers:

| # | Field | Meaning |
|---|---|---|
| 0 | `flags` | See below. **0 means the slot is empty: skip it.** |
| 1 | `waitStart` | Seconds from the prestige to when the build is done and the TE waits begin. |
| 2 | `saleEnd` | Seconds from the prestige to the earliest moment the TE waits may begin (the build phase's end). |
| 3 | `peakELR` | The delivery rate every TE wait runs at, eggs per second. |
| 4–8 | `delivered` | Eggs already delivered per egg when the waits begin, in order Curiosity, Kindness, Integrity, Resilience, Humility. |

## Flags

`flags` is a small integer stored as a float:

| Part | Meaning |
|---|---|
| `flags % 8` | Research Sales the build rides: 1, 2 or 3. **0 for a buy-now build.** |
| `flags & 8` | The build unlocks Tier 13 research. |
| `flags & 16` | H1 does the build wait on Humility, so the waits run Humility, Kindness, Curiosity, Integrity, Resilience (only in tables built for an availability schedule). |
| `flags & 32` | **New: the buy-now build.** |

A buy-now build always has `flags & 32` set, so its `flags` is never 0 even though its sale count is 0.
Possible values: 32 (buy-now), 40 (buy-now + Tier 13), and with 16 added in availability tables.

## What a buy-now build is

The normal builds wait for a Research Sale and buy their last delivery research at the sale's 70%
discount. Once the 1-sale build already reaches the full delivery rate, that wait is usually pure loss:
the farm idles in the earnings set for days. The buy-now build buys whatever is left **at full price,
right away**, swaps to the delivery set and starts the TE waits, with no sale at all.

So for a buy-now build:

- `sales` is 0 and `flags & 32` is set.
- `saleEnd` is when its build phase ended (C3 finished), not a sale's end. It is usually within an hour
  of the prestige, and `waitStart` is close to it.
- `peakELR` is the full delivery rate (the same as the cell's 1-sale build).

**No duration math changes.** Every duration in the Chain Finder comes from `waitStart`, `saleEnd`,
`peakELR` and `delivered` (see `tailTo` in `src/buildTable/cell.ts`), never from the sale count. A
buy-now build is priced exactly like any other build.

## Which builds a cell holds

A cell lists every build still worth choosing. They are **not** in speed order, so compare them.

- **When the 1-sale build reaches the full delivery rate**, the 2- and 3-sale builds are left out (they
  can only reach the same rate later). The cell holds the 1-sale build(s), plus the buy-now build when
  it finishes before the next sale. A start during a sale has no buy-now build.
- **Otherwise** the cell holds the 1-, 2- and 3-sale builds, with or without Tier 13, as before.

So cells hold different numbers of builds. `slots` in the header is the largest; shorter cells leave the
rest as empty slots (`flags` 0). Readers must skip empty slots rather than assume a fixed count.

## Reading it: what to change in an existing reader

1. **Empty slots:** skip a slot whose `flags` is 0 (most readers already do).
2. **Sale count:** take `flags % 8` as before; 0 now means buy-now. Don't treat 0 as invalid.
3. **Buy-now:** read `flags & 32`. Use it for labels ("buy-now" rather than "0-sale") and anywhere the
   code asks "is this a 1-sale build?" for its own reasons. The Chain Finder's one-day rule counts a
   buy-now build at full rate as a one-day build (`isOneDayBuild` in `routeFinder.ts`).
4. **Nothing else:** durations, rates and egg counts read exactly as before.

A reader that ignores bit 32 still prices buy-now builds correctly; it only labels them "0-sale".

## Hab growth: 11 numbers per build

A table with start TEs below 100 has `fields: 11` in its header, and every build has two more numbers. Tables
without such rows have no `fields` and keep the 9-number layout, byte for byte.

| # | Field | Meaning |
|---|---|---|
| 9 | `fillSeconds` | Seconds for empty habs to fill to `peakELR`. **0: habs count as always full** (start TEs of 100 and up). |
| 10 | `filledSeconds` | How many of those had passed when the TE waits began. |

A shift empties the habs, so each egg's wait starts from nothing except the first (Kindness, or Humility with
`flags & 16`), which starts at `filledSeconds`. The rate climbs in a straight line to `peakELR`: `t` seconds from
empty lay `peakELR · t² / (2 · fillSeconds)` eggs up to `fillSeconds`, then `peakELR · (t - fillSeconds / 2)`
(`src/lib/habRamp.ts`). A reader that takes 9 numbers per build must refuse these files; checking the body's
length, as ours always has, does that.

## `saleEnd` against `waitStart`

Every build ends at its last purchase, so `saleEnd` and `waitStart` are usually the same moment. The writer packs
`saleEnd` as `waitStart` when it's under 0.01 s short of it (rounding): the table store refuses a table whose first
build has `saleEnd` before `waitStart`. No duration changes. Tables built from `1bc31a27` up to this change can have
either one larger.

## Reference implementations

- Writer: `packTable` in `src/buildTable/pack.ts` (`body[at] = sales + 8·tier13 + 16·humilityFirst + 32·buyNow`).
- Reader: `readTable` in `src/lib/chainFinder/table.ts` and `unpackTable` in `pack.ts`.
- Builds per cell: `runC3Variants` in `src/auto/shifts/c3.ts`.
- Labels: `buildName` in `src/lib/chainFinder/buildName.ts`.
