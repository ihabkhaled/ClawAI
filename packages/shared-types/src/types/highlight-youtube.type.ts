import type { HighlightYoutubeAccountStatus } from '../enums/highlight-youtube-account-status.enum';
import type { HighlightYoutubeAvailability } from '../enums/highlight-youtube-availability.enum';

export type HighlightYoutubeAccountView = {
  id: string;
  channelId: string;
  channelTitle: string;
  status: HighlightYoutubeAccountStatus;
  connectedAt: string;
  /**
   * True when the user also granted the experimental `youtube.download` permission. Absent from an
   * older server. Nothing in ClawAI uses it yet.
   */
  downloadScopeGranted?: boolean;
};

/** `GET /highlights/youtube/accounts` */
export type HighlightYoutubeAccountsResponse = {
  availability: HighlightYoutubeAvailability;
  items: HighlightYoutubeAccountView[];
};

/** One video of the connected channel's own uploads, as the picker lists it (ADR-260). Never stored. */
export type HighlightYoutubeVideoView = {
  videoId: string;
  title: string;
  /** Length in whole seconds; null when YouTube names none (a live stream, a premiere). */
  durationSeconds: number | null;
};

/**
 * `GET /highlights/youtube/videos?accountId&cursor`: one page (at most 25) of the channel's own
 * uploads. `GET /highlights/youtube/live-streams` answers the same shape for its finished live streams.
 */
export type HighlightYoutubeVideosResponse = {
  items: HighlightYoutubeVideoView[];
  /** Pass it back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
  /** Live-stream list only: set when YouTube says the channel cannot stream live. */
  liveStreamingNotEnabled?: boolean;
};

/** `POST /highlights/youtube/oauth/start` */
export type HighlightYoutubeOauthStartRequest = {
  /** Version of the consent text the user accepted. */
  consentVersion: string;
};

export type HighlightYoutubeOauthStartResponse = {
  /** Always an `https://accounts.google.com/` URL. */
  authorizationUrl: string;
  expiresAt: string;
};

/**
 * `POST /highlights/youtube/oauth/complete`. Google redirects to a frontend page
 * that posts these with the user's bearer token. The response is the account view.
 */
export type HighlightYoutubeOauthCompleteRequest = {
  code: string;
  state: string;
};
