const RESERVED = new Set(['__proto__', 'prototype', 'constructor']);

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `over` laid on `base`, objects merged key by key, anything else replaced. Neither input is changed. A reserved key is dropped. */
export function deepMergeConfig(
  base: Record<string, unknown>,
  over: Record<string, unknown>,
): Record<string, unknown> {
  const out = new Map(Object.entries(base));
  for (const [key, value] of Object.entries(over)) {
    if (RESERVED.has(key)) {
      continue;
    }
    const current = out.get(key);
    out.set(key, isPlain(current) && isPlain(value) ? deepMergeConfig(current, value) : value);
  }
  return Object.fromEntries(out);
}
