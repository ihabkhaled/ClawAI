import {
  HIGHLIGHT_MEDIA_RANGE_MAX_CHARS,
  HIGHLIGHT_MEDIA_RANGE_PATTERN,
} from '../constants/highlight-delivery.constants';
import { HighlightRangeKind } from '../enums/highlight-range-kind.enum';
import type {
  HighlightMediaRangeHeaders,
  HighlightMediaValidators,
  HighlightResolvedRange,
} from '../types/highlight-delivery.types';

function partial(start: number, end: number, totalBytes: number): HighlightResolvedRange {
  return start < totalBytes
    ? { kind: HighlightRangeKind.PARTIAL, start, end: Math.min(end, totalBytes - 1) }
    : { kind: HighlightRangeKind.UNSATISFIABLE };
}

/** `bytes=-n`: the last n bytes. */
function suffix(length: number, totalBytes: number): HighlightResolvedRange {
  return length === 0
    ? { kind: HighlightRangeKind.UNSATISFIABLE }
    : partial(Math.max(0, totalBytes - length), totalBytes - 1, totalBytes);
}

/** One `Range` header against a file of `totalBytes`. A header this does not read means "all". */
export function resolveHighlightRange(
  header: string | undefined,
  totalBytes: number,
): HighlightResolvedRange {
  if (header === undefined || header.length > HIGHLIGHT_MEDIA_RANGE_MAX_CHARS) {
    return { kind: HighlightRangeKind.FULL };
  }
  const match = HIGHLIGHT_MEDIA_RANGE_PATTERN.exec(header.trim());
  const first = match?.[1] ?? '';
  const last = match?.[2] ?? '';
  if (first === '') {
    return last === '' ? { kind: HighlightRangeKind.FULL } : suffix(Number(last), totalBytes);
  }
  const start = Number(first);
  const end = last === '' ? totalBytes - 1 : Number(last);
  return last !== '' && end < start
    ? { kind: HighlightRangeKind.FULL }
    : partial(start, end, totalBytes);
}

/**
 * The `Range` to honour. With an `If-Range` that names another file than this one (RFC 9110), the
 * caller gets the whole file, never a piece to glue onto different bytes.
 */
export function highlightRangeToHonour(
  headers: HighlightMediaRangeHeaders,
  validators: HighlightMediaValidators,
): string | undefined {
  const { range, ifRange } = headers;
  const same =
    ifRange === undefined || ifRange === validators.etag || ifRange === validators.lastModified;
  return same ? range : undefined;
}
