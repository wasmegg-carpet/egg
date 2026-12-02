/** A route leg's build in words: `1-sale`, `2-sale + T13`, `buy-now`, `buy-now + T13`. */
export function buildName(b: { sales: number; tier13: boolean; buyNow?: boolean }): string {
  return `${b.buyNow ? 'buy-now' : `${b.sales}-sale`}${b.tier13 ? ' + T13' : ''}`;
}
