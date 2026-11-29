import { HIGHLIGHT_OAUTH_DENIED_ERROR } from '@/constants/highlight.constants';
import { HighlightOauthCallbackState } from '@/enums/highlight.enum';
import type { HighlightOauthCallback } from '@/types/highlight.types';

/** What Google's redirect asks for: exchange the code, or report a refusal or a broken link. */
export function readHighlightOauthCallback(params: {
  get: (name: string) => string | null;
}): HighlightOauthCallback {
  const error = params.get('error');
  if (error !== null) {
    return {
      state:
        error === HIGHLIGHT_OAUTH_DENIED_ERROR
          ? HighlightOauthCallbackState.DENIED
          : HighlightOauthCallbackState.INVALID,
      request: null,
    };
  }
  const code = params.get('code');
  const state = params.get('state');
  if (code === null || code === '' || state === null || state === '') {
    return { state: HighlightOauthCallbackState.INVALID, request: null };
  }
  return { state: HighlightOauthCallbackState.WORKING, request: { code, state } };
}
