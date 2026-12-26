/**
 * Slack in each Research Sale a build uses: how many hours of saving behind the player can be and still
 * afford everything the plan buys in it. That is the time from the last purchase to the sale's end, plus
 * what is left in the bank after it (as time to earn it), so it can be longer than the sale. Read straight from the plan's actions, with no simulation, so it is cheap enough to always show. What missing
 * those purchases would cost is `timingRisk.ts`'s job.
 */
import type { Action } from '@/types/actions/meta';
import { getNextSaleEnd, getSaleStartForEnd } from 'lib/planners/events';

/** Float residue around a sale's start, in seconds: a purchase this close before it is in the sale. */
const START_EPSILON_SECONDS = 1;
/** And around its end, where a real purchase can land one second before. */
const END_EPSILON_SECONDS = 0.01;

export interface TimedPurchase {
  researchId: string;
  toLevel: number;
  cost: number;
  /** Unix seconds. */
  at: number;
  /** Seconds of earnings left in the bank after it. */
  bankSeconds: number;
}

export interface SaleSlack {
  /** 1-based, in the order the build uses them. */
  number: number;
  start: number;
  end: number;
  /** The sale's research purchases, in order. */
  purchases: TimedPurchase[];
  /** Seconds from the last purchase to the sale's end, plus its `bankSeconds`; null when nothing is
   *  bought in the sale. */
  slackSeconds: number | null;
  /** The last sale the build buys in: nothing after it can make up for a miss. */
  isFinal: boolean;
}

/** Every research purchase in `actions`, with when it lands. `startTime`: unix seconds at the first action. */
export function timedPurchases(actions: readonly Action[], startTime: number): TimedPurchase[] {
  const out: TimedPurchase[] = [];
  let at = startTime;
  for (const action of actions) {
    at += action.totalTimeSeconds || 0;
    if (action.type !== 'buy_research') continue;
    const { researchId, toLevel } = action.payload as { researchId: string; toLevel: number };
    // The bank and earnings right after it (absent on plans saved without snapshots).
    const { bankValue = 0, offlineEarnings = 0 } = action.endState ?? {};
    const bankSeconds = offlineEarnings > 0 ? Math.max(0, bankValue) / offlineEarnings : 0;
    out.push({ researchId, toLevel, cost: action.cost || 0, at, bankSeconds });
  }
  return out;
}

/** The sales a build buys in, first to last. Empty when it buys nothing on sale (a buy-now build). */
export function saleSlacks(actions: readonly Action[], startTime: number): SaleSlack[] {
  const purchases = timedPurchases(actions, startTime);
  if (purchases.length === 0) return [];
  const last = purchases[purchases.length - 1].at;
  const sales: SaleSlack[] = [];
  for (let end = getNextSaleEnd(startTime); ; end = getNextSaleEnd(end + 1)) {
    const start = getSaleStartForEnd(end);
    if (start - START_EPSILON_SECONDS > last) break;
    const inSale = purchases.filter(p => p.at >= start - START_EPSILON_SECONDS && p.at <= end + END_EPSILON_SECONDS);
    const lastBuy = inSale.at(-1);
    sales.push({
      number: sales.length + 1,
      start,
      end,
      purchases: inSale,
      slackSeconds: lastBuy ? Math.max(0, end - lastBuy.at) + lastBuy.bankSeconds : null,
      isFinal: false,
    });
  }
  while (sales.length && sales[sales.length - 1].slackSeconds === null) sales.pop();
  if (sales.length) sales[sales.length - 1].isFinal = true;
  return sales;
}
