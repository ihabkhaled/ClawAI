/** A column and a new value compared as they are stored: decimals as numbers, nothing as null. */
function asStored(value: unknown): string {
  if (value === undefined || value === null) return 'null';
  if (typeof value === 'object' && 'toNumber' in value) {
    return JSON.stringify((value as { toNumber: () => number }).toNumber());
  }
  return JSON.stringify(value);
}

const TIMESTAMPS: ReadonlySet<string> = new Set(['lastSyncedAt', 'lastEnrichedAt']);

/**
 * True when an update would change nothing but the sync's own timestamps. A column the stored
 * record does not carry counts as changed, so the row is written in full.
 */
export function isUnchanged(stored: object, update: object): boolean {
  const current = new Map(Object.entries(stored));
  return Object.entries(update).every(
    ([key, value]) =>
      TIMESTAMPS.has(key) || (current.has(key) && asStored(current.get(key)) === asStored(value)),
  );
}
