/**
 * The shift-saving routes' variant keys and labels (auto/alternatives.ts simulates them). Kept apart
 * from the simulation so the store and components can name them without importing the simulator.
 */
export type AlternativeKey = 'twoC' | 'deliveryFirst';

export const ALTERNATIVE_KEYS: AlternativeKey[] = ['twoC', 'deliveryFirst'];

export const ALTERNATIVE_LABELS: Record<AlternativeKey, string> = {
  twoC: 'two-C build',
  deliveryFirst: 'delivery-first build',
};

export function isAlternativeKey(key: string | undefined): key is AlternativeKey {
  return key === 'twoC' || key === 'deliveryFirst';
}
