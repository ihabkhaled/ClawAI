import { type HighlightAdminYoutubeAppView, HighlightYoutubeAppState } from '@claw/shared-types';

/** The app's state. An older server sends no `state`: it is read from what is stored. */
export function highlightYoutubeAppState(
  view: HighlightAdminYoutubeAppView,
): HighlightYoutubeAppState {
  if (view.state !== undefined) {
    return view.state;
  }
  if (view.clientId === null || !view.hasClientSecret) {
    return HighlightYoutubeAppState.NOT_CONFIGURED;
  }
  return view.enabled ? HighlightYoutubeAppState.READY : HighlightYoutubeAppState.DISABLED;
}
