/** A text field of the event, or undefined when it is absent, empty or not text. */
export function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The text items of a list field; anything else counts as an empty list. */
export function readTextList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/**
 * ADR-162. Anything that is not a non-negative number means no limit: an older publisher must not make AUTO
 * refuse everything.
 */
export function readPriceCap(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}
