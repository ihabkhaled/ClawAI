const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

/** The publication window of a search, when the caller set one; only well-formed dates pass. */
export function publishedRangeOf(filters: Record<string, unknown> | undefined): {
  from: string | null;
  to: string | null;
} {
  const read = (value: unknown): string | null =>
    typeof value === 'string' && DATE_PATTERN.test(value) ? value : null;
  return { from: read(filters?.['publishedFrom']), to: read(filters?.['publishedTo']) };
}

const usDate = (day: string): string => `${day.slice(5, 7)}/${day.slice(8)}/${day.slice(0, 4)}`;

/** Google's custom range (`tbs`), which SerpApi passes through. */
export function googleDateRangeOf(range: {
  from: string | null;
  to: string | null;
}): string | null {
  if (range.from === null && range.to === null) {
    return null;
  }
  const min = range.from === null ? '' : `,cd_min:${usDate(range.from)}`;
  const max = range.to === null ? '' : `,cd_max:${usDate(range.to)}`;
  return `cdr:1${min}${max}`;
}

/** Brave's `freshness` range. It needs both ends, so an open one is filled with the given day. */
export function braveFreshnessOf(
  range: { from: string | null; to: string | null },
  today: string,
): string | null {
  return range.from === null && range.to === null
    ? null
    : `${range.from ?? '1970-01-01'}to${range.to ?? today}`;
}
