import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import type {
  HighlightGoogleResponse,
  HighlightYoutubeFailed,
  HighlightYoutubeResult,
} from '../types/highlight-google.types';
import { highlightGoogleFailure, highlightGoogleReason } from './highlight-google-parse.utility';

export function highlightOk<TValue>(value: TValue): HighlightYoutubeResult<TValue> {
  return { kind: HighlightYoutubeResultKind.OK, value };
}

export function highlightFailed(
  failure: HighlightYoutubeFailure,
  reason: string | null = null,
): HighlightYoutubeFailed {
  return { kind: HighlightYoutubeResultKind.FAILED, failure, reason };
}

/** A refusal as our own failure kind. No answer at all is transient. */
export function highlightRefusal(response: HighlightGoogleResponse | null): HighlightYoutubeFailed {
  if (response === null) return highlightFailed(HighlightYoutubeFailure.TRANSIENT);
  const reason = highlightGoogleReason(response.text);
  return highlightFailed(highlightGoogleFailure(response.status, reason), reason);
}

export function isHighlightSuccessStatus(status: number): boolean {
  return status >= 200 && status < 300;
}
