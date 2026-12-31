/**
 * Narrows an `unknown` value to a plain string-keyed record. Returns
 * `undefined` for null, primitives, and arrays so callers can short-circuit
 * before reading nested fields off a malformed response.
 */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value === null || typeof value !== 'object' || Array.isArray(value)
    ? undefined
    : (value as Record<string, unknown>);
}

/**
 * Coerces an arbitrary `unknown` field into a finite, non-negative integer
 * token count, or `undefined` when the value is absent / not a finite number.
 * Defensive against strings ("123"), nulls, NaN, Infinity, and negatives.
 */
export function toTokenCount(value: unknown): number | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  const coerced = Number(value);
  return !Number.isFinite(coerced) || coerced < 0 ? undefined : Math.floor(coerced);
}

/**
 * Reads a numeric token field by key from a (possibly undefined) record,
 * coercing it through {@link toTokenCount}.
 */
export function readCount(
  record: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  // oxlint-disable-next-line security/detect-object-injection -- the key is a field name written by the caller, never request data
  return record === undefined ? undefined : toTokenCount(record[key]);
}

/**
 * Reads a numeric token field nested one level down, e.g.
 * `usage.prompt_tokens_details.cached_tokens`. Returns `undefined` when either
 * level is absent or malformed, so a provider that omits the detail block is
 * indistinguishable from one that never had it — which is the correct outcome:
 * both mean "no measured sub-count".
 */
export function readNestedCount(
  record: Record<string, unknown> | undefined,
  outerKey: string,
  innerKey: string,
): number | undefined {
  // oxlint-disable-next-line security/detect-object-injection -- the keys are field names written by the caller, never request data
  return readCount(asRecord(record?.[outerKey]), innerKey);
}

/**
 * The reasoning count a `usage` block states: nested the OpenAI way, else flat at the top level
 * (Perplexity). It says how much was thought, not whether the completion count already holds it.
 */
export function readStatedReasoning(
  usage: Record<string, unknown> | undefined,
): number | undefined {
  return (
    readNestedCount(usage, 'completion_tokens_details', 'reasoning_tokens') ??
    readCount(usage, 'reasoning_tokens')
  );
}

/**
 * Sums the defined values of a set of optional counts, returning `undefined`
 * when every one of them is absent.
 *
 * `undefined` and `0` are NOT interchangeable here: `undefined` means the
 * provider reported nothing and the normalizer should fall back to estimating
 * from text, while `0` is a measured zero that must suppress the estimate.
 */
export function sumDefinedCounts(...values: Array<number | undefined>): number | undefined {
  const present = values.filter((value): value is number => value !== undefined);
  return present.length === 0 ? undefined : present.reduce((total, value) => total + value, 0);
}
