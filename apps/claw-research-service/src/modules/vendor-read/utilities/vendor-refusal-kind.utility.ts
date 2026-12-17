/** invariant(security): the longest name of a refusal kept; a vendor's text of any other shape is not a kind. */
const KIND_MAX_CHARS = 60;
const KIND_SHAPE = /^[A-Za-z0-9_-]+$/u;

function kindOf(value: unknown): string | null {
  return typeof value === 'string' &&
    value.length > 1 &&
    value.length <= KIND_MAX_CHARS &&
    KIND_SHAPE.test(value)
    ? value
    : null;
}

/**
 * The kind of refusal a vendor named in an error answer (`error.type`, `error.code` or `code`), such as
 * `max-total-charge-usd-below-minimum` or `not_found`, or null. Only a short plain name is kept: the vendor's
 * message text, and anything else in its body, never leaves here.
 */
export function vendorRefusalKind(bodyText: string | null): string | null {
  if (bodyText === null) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const error = record['error'];
  const nested =
    typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null;
  return kindOf(nested?.['type']) ?? kindOf(nested?.['code']) ?? kindOf(record['code']);
}

/** ` (kind)` to append to a fixed status sentence, or an empty text. */
export function refusalSuffix(bodyText: string | null): string {
  const kind = vendorRefusalKind(bodyText);
  return kind === null ? '' : ` (${kind})`;
}
