import {
  HIGHLIGHT_GOOGLE_REASON_PATTERN,
  HIGHLIGHT_GOOGLE_REASONS,
  HIGHLIGHT_RANGE_PATTERN,
  HIGHLIGHT_RETRY_AFTER_PATTERN,
  HIGHLIGHT_STATUS_SERVER_ERROR,
  HIGHLIGHT_STATUS_TOO_MANY_REQUESTS,
  HIGHLIGHT_STATUS_UNAUTHORIZED,
} from '../constants/highlight-youtube-http.constants';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import {
  highlightGoogleErrorSchema,
  highlightVideoSchema,
} from '../schemas/highlight-google.schema';
import type { HighlightRemoteVideo } from '../types/highlight-google.types';

/** The parsed JSON, or null for anything that is not JSON. */
export function highlightJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** The next byte to send after a 308: 0 without a Range header, null for an unreadable one. */
export function highlightNextOffset(range: string | null): number | null {
  if (range === null) return 0;
  const found = HIGHLIGHT_RANGE_PATTERN.exec(range.slice(0, 64));
  return found?.[1] === undefined ? null : Number(found[1]) + 1;
}

/** A `Retry-After` in seconds as milliseconds. A date form is ignored. */
export function highlightRetryAfterMs(header: string | null): number | null {
  return header === null || !HIGHLIGHT_RETRY_AFTER_PATTERN.test(header.slice(0, 16))
    ? null
    : Number(header) * 1000;
}

/** Google's machine reason, only when it is one short plain word. Never any other text. */
export function highlightGoogleReason(text: string): string | null {
  const parsed = highlightGoogleErrorSchema.safeParse(highlightJson(text));
  if (!parsed.success) return null;
  const { error } = parsed.data;
  const reason = typeof error === 'string' ? error : error.errors?.[0]?.reason;
  return reason !== undefined && HIGHLIGHT_GOOGLE_REASON_PATTERN.test(reason) ? reason : null;
}

/** A 5xx is always transient; otherwise the reason decides, then the status. */
export function highlightGoogleFailure(
  status: number,
  reason: string | null,
): HighlightYoutubeFailure {
  if (status >= HIGHLIGHT_STATUS_SERVER_ERROR) return HighlightYoutubeFailure.TRANSIENT;
  const named = reason === null ? undefined : HIGHLIGHT_GOOGLE_REASONS.get(reason);
  if (named !== undefined) return named;
  if (status === HIGHLIGHT_STATUS_UNAUTHORIZED) return HighlightYoutubeFailure.AUTH;
  return status === HIGHLIGHT_STATUS_TOO_MANY_REQUESTS
    ? HighlightYoutubeFailure.RATE_LIMITED
    : HighlightYoutubeFailure.UNRECOGNIZED;
}

export function toHighlightRemoteVideo(body: unknown): HighlightRemoteVideo | null {
  const parsed = highlightVideoSchema.safeParse(body);
  if (!parsed.success) return null;
  const { id, status, processingDetails } = parsed.data;
  return {
    id,
    privacyStatus: status?.privacyStatus ?? null,
    uploadStatus: status?.uploadStatus ?? null,
    processingStatus: processingDetails?.processingStatus ?? null,
  };
}
