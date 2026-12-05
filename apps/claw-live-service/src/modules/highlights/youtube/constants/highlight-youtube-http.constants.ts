import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';

/** Google's JSON answers are small; anything longer is dropped and treated as unreadable. */
export const HIGHLIGHT_GOOGLE_MAX_RESPONSE_BYTES = 256 * 1024;

export const HIGHLIGHT_CHANNELS_PATH = '/youtube/v3/channels';
export const HIGHLIGHT_VIDEOS_PATH = '/youtube/v3/videos';
export const HIGHLIGHT_PLAYLIST_ITEMS_PATH = '/youtube/v3/playlistItems';
export const HIGHLIGHT_LIVE_BROADCASTS_PATH = '/youtube/v3/liveBroadcasts';
export const HIGHLIGHT_UPLOAD_PATH = '/upload/youtube/v3/videos';
export const HIGHLIGHT_UPLOAD_PARTS = 'snippet,status,paidProductPlacementDetails';
export const HIGHLIGHT_VIDEO_STATUS_PARTS = 'status,processingDetails';
/** videos.list part that names the channel a video belongs to (quota 1). */
export const HIGHLIGHT_VIDEO_OWNER_PARTS = 'snippet';
/** channels.list part that names the channel's uploads playlist (quota 1), ADR-260. */
export const HIGHLIGHT_CHANNEL_UPLOADS_PARTS = 'contentDetails';
/** playlistItems.list part with the title and the video id of each entry (quota 1). */
export const HIGHLIGHT_PLAYLIST_ITEM_PARTS = 'snippet';
/** videos.list part with each video's length and owner (quota 1). */
export const HIGHLIGHT_VIDEO_LENGTH_PARTS = 'contentDetails,snippet';
/** liveBroadcasts.list (quota 1): only the ids, which are the ids of the recordings' videos. */
export const HIGHLIGHT_LIVE_BROADCAST_PARTS = 'id';
/** videos.list part with each recording's title, owner, length and processing state (quota 1). */
export const HIGHLIGHT_LIVE_VIDEO_PARTS = 'contentDetails,snippet,status';
/** Google's partial response: no descriptions, so 25 recordings stay under the response limit. */
export const HIGHLIGHT_LIVE_VIDEO_FIELDS =
  'items(id,snippet(title,channelId),contentDetails(duration),status(uploadStatus))';
export const HIGHLIGHT_VIDEO_PROCESSED = 'processed';
export const HIGHLIGHT_LIVE_NOT_ENABLED_REASON = 'liveStreamingNotEnabled';
export const HIGHLIGHT_UPLOAD_MIME_TYPE = 'video/mp4';
export const HIGHLIGHT_SESSION_URL_MAX_CHARS = 4096;

export const HIGHLIGHT_STATUS_RESUME_INCOMPLETE = 308;
export const HIGHLIGHT_STATUS_UNAUTHORIZED = 401;
export const HIGHLIGHT_STATUS_BAD_REQUEST = 400;
export const HIGHLIGHT_STATUS_TOO_MANY_REQUESTS = 429;
export const HIGHLIGHT_STATUS_SERVER_ERROR = 500;
export const HIGHLIGHT_SESSION_GONE_STATUSES: ReadonlySet<number> = new Set([404, 410]);

/** `Range: bytes=0-524287`. Anchored, one bounded repeat: linear. */
export const HIGHLIGHT_RANGE_PATTERN = /^bytes=0-(\d{1,15})$/u;
export const HIGHLIGHT_RETRY_AFTER_PATTERN = /^\d{1,6}$/u;
/** A Google reason or OAuth error string that is safe to compare and to log. */
export const HIGHLIGHT_GOOGLE_REASON_PATTERN = /^\w{1,64}$/u;

/** Google's `reason` (Data API) and `error` (OAuth) strings. Checked before the HTTP status. */
export const HIGHLIGHT_GOOGLE_REASONS: ReadonlyMap<string, HighlightYoutubeFailure> = new Map([
  ['authError', HighlightYoutubeFailure.AUTH],
  ['authorizationRequired', HighlightYoutubeFailure.AUTH],
  ['insufficientPermissions', HighlightYoutubeFailure.AUTH],
  ['invalid_grant', HighlightYoutubeFailure.AUTH],
  // The token belongs to another OAuth client: only connecting again helps.
  ['unauthorized_client', HighlightYoutubeFailure.AUTH],
  ['invalid_client', HighlightYoutubeFailure.APP],
  ['accessNotConfigured', HighlightYoutubeFailure.APP],
  ['quotaExceeded', HighlightYoutubeFailure.PROJECT_QUOTA],
  ['dailyLimitExceeded', HighlightYoutubeFailure.PROJECT_QUOTA],
  ['uploadLimitExceeded', HighlightYoutubeFailure.CHANNEL_LIMIT],
  ['rateLimitExceeded', HighlightYoutubeFailure.RATE_LIMITED],
  ['userRateLimitExceeded', HighlightYoutubeFailure.RATE_LIMITED],
  ['uploadRateLimitExceeded', HighlightYoutubeFailure.RATE_LIMITED],
  ['youtubeSignupRequired', HighlightYoutubeFailure.CHANNEL_UNUSABLE],
  ['channelClosed', HighlightYoutubeFailure.CHANNEL_UNUSABLE],
  ['channelSuspended', HighlightYoutubeFailure.CHANNEL_UNUSABLE],
  ['authenticatedUserAccountClosed', HighlightYoutubeFailure.CHANNEL_UNUSABLE],
  ['authenticatedUserAccountSuspended', HighlightYoutubeFailure.CHANNEL_UNUSABLE],
  ['invalidTitle', HighlightYoutubeFailure.METADATA],
  ['invalidDescription', HighlightYoutubeFailure.METADATA],
  ['invalidTags', HighlightYoutubeFailure.METADATA],
  ['invalidVideoMetadata', HighlightYoutubeFailure.METADATA],
  ['invalidCategoryId', HighlightYoutubeFailure.METADATA],
  ['defaultLanguageNotSet', HighlightYoutubeFailure.METADATA],
  ['forbidden', HighlightYoutubeFailure.REJECTED],
  ['forbiddenPrivacySetting', HighlightYoutubeFailure.REJECTED],
  ['forbiddenLicenseSetting', HighlightYoutubeFailure.REJECTED],
  ['invalidPublishAt', HighlightYoutubeFailure.REJECTED],
  ['invalidFilename', HighlightYoutubeFailure.REJECTED],
  ['mediaBodyRequired', HighlightYoutubeFailure.REJECTED],
]);
