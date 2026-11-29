import { HighlightSessionResultKind } from '../enums/highlight-session-result-kind.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HIGHLIGHT_TRANSIENT_FAILURES } from '../constants/highlight-youtube-upload.constants';
import type {
  HighlightSessionCursor,
  HighlightSessionResult,
  HighlightUploadSessionInput,
} from '../types/highlight-upload.types';

export function highlightSessionCursor(input: HighlightUploadSessionInput): HighlightSessionCursor {
  return {
    offset: 0,
    finalDispatched: input.finalDispatched,
    saved: input.finalDispatched ? input.totalBytes : input.savedBytes,
    asking: input.resume || input.finalDispatched,
    failures: 0,
    stalls: 0,
    refreshed: false,
  };
}

export function highlightSessionEnd(
  kind: Exclude<
    HighlightSessionResultKind,
    HighlightSessionResultKind.COMPLETED | HighlightSessionResultKind.FAILED
  >,
): HighlightSessionResult {
  return { kind };
}

/**
 * No access token. A passing failure keeps the session. After the last chunk was sent, only a dead
 * grant or a broken app is reported (both keep the upload waiting): nothing may end it as failed.
 */
export function highlightTokenFailureResult(
  failure: HighlightYoutubeFailure,
  finalDispatched: boolean,
): HighlightSessionResult {
  const passing =
    HIGHLIGHT_TRANSIENT_FAILURES.has(failure) ||
    (finalDispatched &&
      failure !== HighlightYoutubeFailure.AUTH &&
      failure !== HighlightYoutubeFailure.APP);
  return passing
    ? { kind: HighlightSessionResultKind.INTERRUPTED }
    : { kind: HighlightSessionResultKind.FAILED, failure };
}
