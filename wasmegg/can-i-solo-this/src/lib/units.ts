// Egg, Inc. number formatting helpers used by the solver tables.

const UNITS: [string, number][] = [
  ['K', 3],
  ['M', 6],
  ['B', 9],
  ['T', 12],
  ['q', 15],
  ['Q', 18],
  ['s', 21],
  ['S', 24],
  ['o', 27],
  ['N', 30],
  ['d', 33],
  ['U', 36],
  ['D', 39],
  ['Td', 42],
  ['qd', 45],
  ['Qd', 48],
  ['sd', 51],
  ['Sd', 54],
  ['Od', 57],
  ['Nd', 60],
  ['V', 63],
  ['uV', 66],
  ['dV', 69],
  ['tV', 72],
  ['qV', 75],
  ['QV', 78],
  ['sV', 81],
  ['SV', 84],
  ['OV', 87],
  ['NV', 90],
  ['tT', 93],
];

const SYM_TO_OOM = new Map(UNITS);
const OOM_TO_SYM = new Map(UNITS.map(([s, o]) => [o, s] as [number, string]));
const SYMBOLS_BY_LENGTH = UNITS.map(([s]) => s).sort((a, b) => b.length - a.length);

/** Parses "1.534N", "909.791o", "1e27" or a plain number. Returns NaN if unreadable. */
export function parseEI(input: string | number): number {
  if (typeof input === 'number') return input;
  const s = input.trim().replace(/,/g, '').replace(/%$/, '');
  for (const sym of SYMBOLS_BY_LENGTH) {
    if (s.endsWith(sym)) {
      const num = parseFloat(s.slice(0, -sym.length));
      return num * 10 ** SYM_TO_OOM.get(sym)!;
    }
  }
  return parseFloat(s);
}

/** Formats with the EI suffix ladder: 1534e27 -> "1.534N". */
export function formatEI(x: number): string {
  if (!isFinite(x) || x <= 0) return String(x);
  let oom = Math.floor(Math.log10(x));
  oom -= ((oom % 3) + 3) % 3;
  oom = Math.max(0, Math.min(oom, 93));
  if (oom < 3) return x.toFixed(x < 10 ? 2 : 0);
  return `${(x / 10 ** oom).toFixed(3)}${OOM_TO_SYM.get(oom) ?? 'e' + oom}`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !isFinite(seconds)) return '--';
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return '<1m';
}

/** Whole number with thousands separators, exact for big integers when given a bigint. */
export function formatWhole(x: number | bigint): string {
  const v = typeof x === 'bigint' ? x : BigInt(Math.round(x));
  return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
