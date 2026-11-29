import { sha256Hex } from '../../../../common/utilities/hash.utility';

/** JSON with object keys sorted, so the same request always gives the same text. */
export function highlightStableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => highlightStableJson(item)).join(',')}]`;
  }
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null';
  const entries = Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  const fields = entries.map(
    ([key, item]) => `${JSON.stringify(key)}:${highlightStableJson(item)}`,
  );
  return `{${fields.join(',')}}`;
}

/** The same Idempotency-Key with another hash is a conflict. */
export function highlightRequestHash(body: unknown): string {
  return sha256Hex(highlightStableJson(body));
}
