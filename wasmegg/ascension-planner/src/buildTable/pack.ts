/**
 * AutoAutoAP's `table.bin` layout, written and read back. Shared by scripts/buildTable.ts `--pack`
 * and the Table Builder's in-browser build; Node-free.
 */
import { EGG_ORDER, WEEK_HOURS, type BuildParams } from './cell';

/** Numbers per build slot in table.bin: [sales + 8 if tier 13 + 16 if H1 does the build wait (only in tables
 *  built for an availability schedule) + 32 if the buy-now build (sales 0) (0 = empty), waitStart, saleEnd,
 *  peakELR, delivered x 5]. See TABLE_FORMAT.md. */
const FIELDS = 9;
/** With hab growth in any build (start TEs below 100): two more, `fillSeconds` (0 = habs count as full)
 *  and `filledSeconds`. The header then says `fields: 11`; other tables keep the 9-number layout. */
const GROWTH_FIELDS = 11;

/** Seconds `saleEnd` may fall short of `waitStart` and still be the same moment. They come from two sums that
 *  round differently (up to 0.0004 s apart in a TE 120-360 table), and most builds' last purchase is when
 *  their waits begin. */
const SAME_MOMENT_SECONDS = 0.01;

/**
 * `saleEnd` as packed: `waitStart` when it's only rounding short of it. The table store refuses a table whose
 * first build has `saleEnd` before `waitStart`, and `isOneDayBuild` compares the two. No duration changes: the
 * waits begin at the later of them. A real gap is left alone.
 */
function packedSaleEnd(b: BuildParams): number {
  const short = b.waitStart - b.saleEnd;
  return short > 0 && short < SAME_MOMENT_SECONDS ? b.waitStart : b.saleEnd;
}

export interface Cell {
  te: number;
  h: number;
  builds: BuildParams[];
}

/**
 * AutoAutoAP's table file (their src/search/precomputedTable.ts `packTable`, byte for byte): a
 * little-endian uint32 header length, the header as UTF-8 JSON, padding to 8 bytes, then float64s
 * for each start TE `from..to`, each of the 168 hours, `slots` builds. Start TEs with no cells are
 * left as empty slots.
 */
export function packTable(header: Record<string, unknown> & { from: number; to: number }, cells: Cell[]): Uint8Array<ArrayBuffer> {
  const slots = Math.max(1, ...cells.map(c => c.builds.length));
  const growth = cells.some(c => c.builds.some(b => b.fillSeconds));
  const fields = growth ? GROWTH_FIELDS : FIELDS;
  const { fields: _old, ...rest } = header;
  const json = new TextEncoder().encode(JSON.stringify({ ...rest, slots, ...(growth ? { fields } : {}) }));
  const start = Math.ceil((4 + json.length) / 8) * 8;
  const count = (header.to - header.from + 1) * WEEK_HOURS * slots * fields;
  const bytes = new Uint8Array(start + count * 8);
  new DataView(bytes.buffer).setUint32(0, json.length, true);
  bytes.set(json, 4);
  const body = new Float64Array(bytes.buffer, start, count);
  for (const c of cells) {
    c.builds.forEach((b, i) => {
      const at = (((c.te - header.from) * WEEK_HOURS + c.h) * slots + i) * fields;
      body[at] = b.sales + (b.tier13 ? 8 : 0) + (b.humilityFirst ? 16 : 0) + (b.buyNow ? 32 : 0);
      body[at + 1] = b.waitStart;
      body[at + 2] = packedSaleEnd(b);
      body[at + 3] = b.peakELR;
      for (let e = 0; e < EGG_ORDER.length; e++) body[at + 4 + e] = b.delivered[e];
      if (growth) {
        body[at + 9] = b.fillSeconds ?? 0;
        body[at + 10] = b.filledSeconds ?? 0;
      }
    });
  }
  return bytes;
}

/** A packed file's header and every cell in it, as `packTable` was given them (empty slots dropped, and
 *  `saleEnd` as `packedSaleEnd` has it). */
export function unpackTable(bytes: Uint8Array): { header: Record<string, unknown> & { from: number; to: number; slots: number }; cells: Cell[] } {
  if (bytes.byteLength < 4) throw new Error('that file is not a precomputed table');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = view.getUint32(0, true);
  let header;
  try {
    header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + len)));
  } catch {
    throw new Error('that file is not a precomputed table');
  }
  if (!header || !Number.isInteger(header.from) || !Number.isInteger(header.to) || !Number.isInteger(header.slots))
    throw new Error('that file is not a precomputed table');
  const start = Math.ceil((4 + len) / 8) * 8;
  const fields = header.fields ?? FIELDS;
  const expected = start + (header.to - header.from + 1) * WEEK_HOURS * header.slots * fields * 8;
  if (bytes.byteLength !== expected) throw new Error(`the table is incomplete: ${bytes.byteLength} bytes, its header says ${expected}`);
  const body = new Float64Array(bytes.buffer.slice(bytes.byteOffset + start, bytes.byteOffset + bytes.byteLength));
  const cells: Cell[] = [];
  for (let te = header.from; te <= header.to; te++)
    for (let h = 0; h < WEEK_HOURS; h++) {
      const key = (te - header.from) * WEEK_HOURS + h;
      const builds: BuildParams[] = [];
      for (let i = 0; i < header.slots; i++) {
        const at = (key * header.slots + i) * fields;
        const flags = body[at];
        if (!flags) continue;
        builds.push({
          sales: flags % 8,
          tier13: (flags & 8) !== 0,
          waitStart: body[at + 1],
          saleEnd: body[at + 2],
          peakELR: body[at + 3],
          delivered: Array.from(body.subarray(at + 4, at + 4 + EGG_ORDER.length)),
          ...((flags & 16) !== 0 ? { humilityFirst: true } : {}),
          ...((flags & 32) !== 0 ? { buyNow: true } : {}),
          ...(fields >= GROWTH_FIELDS && body[at + 9] > 0 ? { fillSeconds: body[at + 9], filledSeconds: body[at + 10] } : {}),
        });
      }
      cells.push({ te, h, builds });
    }
  return { header, cells };
}

/** The packed file read back the way their `readTable` reads it: every cell must come back exact,
 *  but for `packedSaleEnd`. */
export function checkPacked(bytes: Uint8Array, cells: Cell[]): void {
  const back = new Map(unpackTable(bytes).cells.map(c => [c.te * WEEK_HOURS + c.h, c.builds]));
  for (const c of cells)
    if (
      JSON.stringify(back.get(c.te * WEEK_HOURS + c.h)) !==
      JSON.stringify(c.builds.map(b => ({ ...b, saleEnd: packedSaleEnd(b) })))
    )
      throw new Error(`cell TE ${c.te} hour ${c.h} did not read back`);
}
