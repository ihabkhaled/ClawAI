// Small numeric helpers shared by the summary, the comparison and the load test.

export function percentile(values, p) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

export function mean(values) {
  const numbers = values.filter((v) => Number.isFinite(v));
  return numbers.length === 0 ? null : numbers.reduce((a, b) => a + b, 0) / numbers.length;
}

export const pct = (n, d) => (d === 0 ? 'n/a' : `${((100 * n) / d).toFixed(1)}%`);

export const ratioText = (value) => (value === null ? 'n/a' : `${(100 * value).toFixed(1)}%`);

export const fixed = (value, digits = 2) => (value === null ? 'n/a' : value.toFixed(digits));
