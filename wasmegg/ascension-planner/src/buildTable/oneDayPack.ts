/**
 * The one-day build answers (lib/chainFinder/oneDayBuilds.ts) packed as a table file, so the table
 * store takes them like any table: it accepts only files shaped like one (a header, the exact cell
 * length for its TE range, a plausible build) under a table name. The answers ride in the header's
 * `oneDayBuilds`; the one row of cells is a placeholder the Chain Finder never reads.
 *
 * Nothing picks it as a table: it has no delivery set and no `deliveryKey`, which every catalog
 * lookup needs (tableCatalog.ts `deliveryTables`, tableBuilder/existingTable.ts `storeDeliveryTables`),
 * and its TE range is 0 to 0.
 */
import { packTable } from './pack';
import { ONE_DAY_FILE, SALE_START_HOUR, type OneDayBuilds } from '@/lib/chainFinder/oneDayBuilds';

export { ONE_DAY_FILE };

export function packOneDayBuilds(file: OneDayBuilds): Uint8Array<ArrayBuffer> {
  const maxed = file.sets[0];
  return packTable(
    {
      version: 1,
      from: 0,
      to: 0,
      // Says what this is to anyone reading the store's file; the store keeps these fields as they are.
      contents: 'one-day-builds',
      builtAt: file.builtAt,
      simVersion: file.simVersion,
      ...(file.simChange ? { simChange: file.simChange } : {}),
      colleggtibles: file.colleggtibles,
      doubleEarnings: file.doubleEarnings,
      oneDayBuilds: file,
    },
    [
      {
        te: 0,
        h: SALE_START_HOUR,
        // A placeholder build that passes the store's spot check: one sale, bought in it, at full rate.
        builds: [{ sales: 1, tier13: false, waitStart: 0, saleEnd: 86400, peakELR: maxed?.peak ?? 1, delivered: [0, 0, 0, 0, 0] }],
      },
    ]
  );
}
