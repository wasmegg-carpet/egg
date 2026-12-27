import { describe, expect, it } from 'vitest';
import { c3VariantKey, runC3Variants } from './c3';
import { runUntilShift } from '../ascension';
import { maxedBaseState, maxedContext } from '@/buildTable/maxedAccount';
import { contextAt, startStateAt } from '@/buildTable/cell';
import { hourStart } from '@/buildTable/prefixReuse';
import { isOneDayBuild } from '@/lib/chainFinder/routeFinder';
import { buildName } from '@/lib/chainFinder/buildName';

/** The maxed account's C3 variants at `te`, prestiged at hour `h` of the reference week. */
function variantsAt(te: number, h: number) {
  const context = contextAt(maxedContext(), hourStart(h));
  const pre = runUntilShift(startStateAt(maxedBaseState(), te), context, 'C3');
  const c3Start = context.ascensionStartTime + ((pre.state.lastStepTime || 0) - context.planStartOffset);
  return { context, c3Start, variants: runC3Variants(pre.state, context, 3, false).filter(v => !v.impossible) };
}

const TUESDAY_9 = 24 + 9;
const FRIDAY_9 = 4 * 24 + 9; // the Research Sale starts

describe('runC3Variants', () => {
  it('a full-rate 1-sale build replaces the 2- and 3-sale builds with a buy-now build before the sale', () => {
    const { context, variants } = variantsAt(420, TUESDAY_9);
    const keys = variants.map(c3VariantKey);
    expect(keys.some(k => k.startsWith('buy-now'))).toBe(true);
    expect(keys.some(k => k.startsWith('2-sale') || k.startsWith('3-sale'))).toBe(false);
    const buyNow = variants.find(v => v.saleCount === 0)!;
    // Its build phase ends where C3 did: long before Friday's sale.
    expect(buyNow.buildPhaseEnd).toBeLessThan(context.ascensionStartTime + 6 * 3600);
  }, 120_000);

  it('no buy-now build when the sale is already running', () => {
    const keys = variantsAt(420, FRIDAY_9).variants.map(c3VariantKey);
    expect(keys.some(k => k.startsWith('buy-now'))).toBe(false);
    expect(keys.some(k => k.startsWith('2-sale') || k.startsWith('3-sale'))).toBe(false);
  }, 120_000);

  it('below full rate, the 2- and 3-sale builds stay and there is no buy-now build', () => {
    const keys = variantsAt(250, TUESDAY_9).variants.map(c3VariantKey);
    expect(keys.some(k => k.startsWith('buy-now'))).toBe(false);
    expect(keys.some(k => k.startsWith('2-sale'))).toBe(true);
    expect(keys.some(k => k.startsWith('3-sale'))).toBe(true);
  }, 120_000);
});

describe('every build ends at its last purchase', () => {
  // TE 450 from Tuesday buys everything at once; TE 300 from Monday finishes its 3-sale build in the
  // second sale. Both used to wait days for a sale with nothing left to buy.
  it.each([
    [450, TUESDAY_9],
    [300, 0],
    [250, TUESDAY_9],
  ])('TE %i, hour %i', (te, h) => {
    const { c3Start, variants } = variantsAt(te, h);
    expect(variants.length).toBeGreaterThan(0);
    for (const v of variants) {
      const actions = v.result.actions;
      const last = actions.map(a => a.type).lastIndexOf('buy_research');
      expect(actions.slice(last + 1).filter(a => a.totalTimeSeconds > 0)).toEqual([]);
      // K3 waits only for its TE target, not for the last sale to end.
      expect(v.buildPhaseEnd).toBeCloseTo(c3Start + v.result.elapsedSeconds, 3);
    }
  }, 300_000);
});

describe('buy-now in the Chain Finder', () => {
  const b = { sales: 0, tier13: false, waitStart: 1800, saleEnd: 1800, peakELR: 100, delivered: [0, 0, 0, 0, 0], buyNow: true };
  it('counts as a one-day build at full rate', () => {
    expect(isOneDayBuild(b, 100)).toBe(true);
    expect(isOneDayBuild({ ...b, peakELR: 90 }, 100)).toBe(false);
  });
  it('is named buy-now', () => {
    expect(buildName(b)).toBe('buy-now');
    expect(buildName({ ...b, tier13: true })).toBe('buy-now + T13');
    expect(buildName({ sales: 2, tier13: false })).toBe('2-sale');
  });
});
