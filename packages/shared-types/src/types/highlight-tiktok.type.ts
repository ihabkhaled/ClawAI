import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightRenditionAspect } from '../enums/highlight-rendition-aspect.enum';
import type { HighlightTiktokPostStatus } from '../enums/highlight-tiktok-post-status.enum';
import type { HighlightTiktokPrivacy } from '../enums/highlight-tiktok-privacy.enum';
import type { HighlightYoutubeAccountStatus } from '../enums/highlight-youtube-account-status.enum';
import type { HighlightYoutubeAppRequirement } from '../enums/highlight-youtube-app-requirement.enum';
import type { HighlightYoutubeAppState } from '../enums/highlight-youtube-app-state.enum';
import type { HighlightYoutubeAvailability } from '../enums/highlight-youtube-availability.enum';
import type { HighlightPublishSchedule } from './highlight-publication.type';

export type HighlightTiktokAccountView = {
  id: string;
  nickname: string;
  status: HighlightYoutubeAccountStatus;
  connectedAt: string;
};

/** `GET /highlights/tiktok/accounts`. `availability` is never `SOURCE_IS_YOUTUBE`. */
export type HighlightTiktokAccountsResponse = {
  availability: HighlightYoutubeAvailability;
  items: HighlightTiktokAccountView[];
};

/** `POST /highlights/tiktok/oauth/start` (no body). */
export type HighlightTiktokOauthStartResponse = {
  /** Always an `https://www.tiktok.com/` URL. */
  authorizationUrl: string;
  expiresAt: string;
};

/** `POST /highlights/tiktok/oauth/complete`: what TikTok put on the callback page's query. */
export type HighlightTiktokOauthCompleteRequest = {
  code: string;
  state: string;
};

/** The server-enforced numbers the post form needs. */
export type HighlightTiktokLimits = {
  /** The form's starting gap. */
  defaultGapMinutes: number;
  /** The most minutes between consecutive posts, and before the first one. */
  maxGapMinutes: number;
  /** No post may be later than this many hours from now. */
  maxHoldHours: number;
  /** Posts per account in any 24 hours; more roll over to the next day at the same pace. */
  dailyPostLimit: number;
  postsInLast24Hours: number;
  /** The latest waiting post of this account, or null. The next start is at most `maxGapMinutes` after it (or after now). */
  latestPendingAt: string | null;
  maxTitleChars: number;
};

/**
 * `GET /highlights/tiktok/accounts/:id/creator-info`: fetched from TikTok every time the post form
 * opens. Show `nickname`. `privacyOptions` has NO default. A `*Disabled` toggle is greyed out.
 */
export type HighlightTiktokCreatorInfoResponse = {
  nickname: string;
  username: string;
  avatarUrl: string | null;
  privacyOptions: HighlightTiktokPrivacy[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoDurationSeconds: number;
  /** The app is not audited by TikTok: only `SELF_ONLY` is accepted. */
  onlyPrivateAllowed: boolean;
  limits: HighlightTiktokLimits;
};

export type HighlightTiktokPostClip = {
  clipId: string;
  /** The caption the user approved, at most `HIGHLIGHT_TIKTOK_TITLE_MAX_CHARS`. May be empty. */
  title: string;
};

/**
 * `POST /highlights/jobs/:id/tiktok/posts` (header `Idempotency-Key` required). A clip goes out at
 * its `schedule.times` entry, else at `startAt + index * gapMinutes`, `index` following `clips`.
 * "Post now" is `startAt` = now.
 */
export type HighlightCreateTiktokPostsRequest = {
  accountId: string;
  aspect: HighlightRenditionAspect;
  clips: HighlightTiktokPostClip[];
  schedule: HighlightPublishSchedule;
  /** Chosen by the user; the form has no default. */
  privacyLevel: HighlightTiktokPrivacy;
  /** All three are off until the user turns them on. */
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  /** Commercial content disclosure. When on, `yourBrand` or `brandedContent` (or both) is true. */
  commercialDisclosure: boolean;
  yourBrand: boolean;
  /** Branded content cannot be `SELF_ONLY`. */
  brandedContent: boolean;
  /** `HIGHLIGHT_TIKTOK_CONSENT_VERSION`, with the declaration the user agreed to. */
  consentVersion: string;
  consentAccepted: true;
};

export type HighlightTiktokPostView = {
  id: string;
  jobId: string;
  clipId: string;
  accountId: string | null;
  accountNickname: string | null;
  aspect: HighlightRenditionAspect;
  status: HighlightTiktokPostStatus;
  /** Blank once the job's results are wiped. */
  title: string;
  privacyLevel: HighlightTiktokPrivacy;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  yourBrand: boolean;
  brandedContent: boolean;
  /**
   * When ClawAI posts it (or posted it). It can differ from the request: the daily limit moves
   * extra clips to the next day, an outage moves the whole queue later, and a cancel closes a gap.
   */
  publishAt: string;
  errorCode: HighlightErrorCode | null;
  /** TikTok's own `fail_reason`, when it gave one. */
  failReason: string | null;
  /** TikTok's public post id, once TikTok reports one. */
  postId: string | null;
  createdAt: string;
  publishedAt: string | null;
};

/** The create response (earliest `publishAt` first) and `GET /highlights/tiktok/posts?jobId=` (latest first). */
export type HighlightTiktokPostListResponse = {
  items: HighlightTiktokPostView[];
};

/** `PUT /highlights/admin/tiktok-app` */
export type HighlightAdminTiktokAppUpdateRequest = {
  clientKey: string;
  /** Write-only. Leave out to keep the stored one (same client key only). */
  clientSecret?: string;
  enabled: boolean;
  /** True only after TikTok audited the app; until then only `SELF_ONLY` posts are accepted. */
  audited: boolean;
};

/** `GET /highlights/admin/tiktok-app` */
export type HighlightAdminTiktokAppView = {
  clientKey: string | null;
  hasClientSecret: boolean;
  /** Register exactly this in TikTok's Login Kit. */
  redirectUri: string;
  /** TikTok downloads clips from under this address: verify its domain in TikTok's URL properties. */
  pullUrlPrefix: string;
  enabled: boolean;
  audited: boolean;
  updatedAt: string | null;
  configured: boolean;
  state: HighlightYoutubeAppState;
  missing: HighlightYoutubeAppRequirement[];
};
