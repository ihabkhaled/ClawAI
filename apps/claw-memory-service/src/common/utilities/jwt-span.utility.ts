import {
  JWT_PREFIX,
  JWT_SEGMENT_MIN_CHARS,
  JWT_SEGMENT_SEPARATOR_CODE,
} from '../constants/jwt-shape.constants';
import type { TextSpan } from '../types/text-span.types';
import { isAsciiWordBoundary, isAsciiWordCode, isBase64UrlCode } from './ascii-word-char.utility';

/** First index at or after `from` that is not base64url (or the text length). */
function runEnd(text: string, from: number): number {
  let index = from;
  while (index < text.length && isBase64UrlCode(text.charCodeAt(index))) {
    index += 1;
  }
  return index;
}

/**
 * Where a JWT that starts at `start` ends, or -1. `headerEnd` is the end of the run the prefix
 * opens. A run before a dot is always read whole (a dot is not base64url, so a shorter run never
 * reaches one); only the last run can stop early, at the last word boundary it holds.
 */
function jwtEnd(text: string, start: number, headerEnd: number): number {
  const headerLength = headerEnd - (start + JWT_PREFIX.length);
  if (
    headerLength < JWT_SEGMENT_MIN_CHARS ||
    text.charCodeAt(headerEnd) !== JWT_SEGMENT_SEPARATOR_CODE
  ) {
    return -1;
  }
  const payloadStart = headerEnd + 1;
  const payloadEnd = runEnd(text, payloadStart);
  if (
    payloadEnd - payloadStart < JWT_SEGMENT_MIN_CHARS ||
    text.charCodeAt(payloadEnd) !== JWT_SEGMENT_SEPARATOR_CODE
  ) {
    return -1;
  }
  const signatureStart = payloadEnd + 1;
  const signatureEnd = runEnd(text, signatureStart);
  for (let end = signatureEnd; end >= signatureStart + JWT_SEGMENT_MIN_CHARS; end -= 1) {
    if (isAsciiWordBoundary(text, end)) {
      return end;
    }
  }
  return -1;
}

/**
 * Every JWT-shaped span, exactly the matches of
 * `/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g`, in linear time.
 *
 * The regex tried every `eyJ` inside one long run and rescanned the run to its end each time.
 * Every start inside one run shares that run's end, so one failed start fails them all: the scan
 * moves past the run instead of retrying it. Each run is read at most three times (as header,
 * payload and signature of different starts).
 */
export function findJwtSpans(text: string): TextSpan[] {
  const spans: TextSpan[] = [];
  let from = 0;
  for (;;) {
    const start = text.indexOf(JWT_PREFIX, from);
    if (start < 0) {
      return spans;
    }
    if (start > 0 && isAsciiWordCode(text.charCodeAt(start - 1))) {
      from = start + 1;
      continue;
    }
    const headerEnd = runEnd(text, start + JWT_PREFIX.length);
    const end = jwtEnd(text, start, headerEnd);
    if (end < 0) {
      from = headerEnd;
      continue;
    }
    spans.push({ start, end });
    from = end;
  }
}
