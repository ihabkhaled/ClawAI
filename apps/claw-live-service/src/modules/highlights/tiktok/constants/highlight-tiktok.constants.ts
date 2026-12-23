import {
  HighlightRenditionStatus,
  HighlightTiktokPostStatus,
  type Prisma,
} from '../../../../generated/prisma';
import type {
  HighlightTiktokEndpoints,
  HighlightTiktokTimings,
} from '../types/highlight-tiktok.types';

/** Injection token of TikTok's addresses. Only a spec replaces them: no env var, no admin field. */
export const HIGHLIGHT_TIKTOK_ENDPOINTS = Symbol('HIGHLIGHT_TIKTOK_ENDPOINTS');
/** Injection token of the waits; specs shrink them. */
export const HIGHLIGHT_TIKTOK_TIMINGS = Symbol('HIGHLIGHT_TIKTOK_TIMINGS');

export const HIGHLIGHT_DEFAULT_TIKTOK_ENDPOINTS: HighlightTiktokEndpoints = {
  authorizeUrl: 'https://www.tiktok.com/v2/auth/authorize/',
  apiOrigin: 'https://open.tiktokapis.com',
};

export const HIGHLIGHT_DEFAULT_TIKTOK_TIMINGS: HighlightTiktokTimings = {
  // invariant(math): the clock of the publisher, far below the one minute two posts are apart.
  tickMs: 15_000,
  /** Below the post and refresh leases, so a holder cannot outlive them. */
  // invariant(math): must stay shorter than the refresh and post leases below.
  requestTimeoutMs: 20_000,
  /** TikTok allows 30 status questions a minute per token. */
  statusPollMs: 30_000,
  // invariant(math): one step of waiting out another replica, times the tries below.
  refreshWaitMs: 500,
};

export const HIGHLIGHT_TIKTOK_SCOPES: readonly string[] = ['user.info.basic', 'video.publish'];
export const HIGHLIGHT_TIKTOK_CALLBACK_PATH = '/highlights/tiktok/callback';
export const HIGHLIGHT_TIKTOK_APP_ID = 'singleton';
export const HIGHLIGHT_TIKTOK_NICKNAME_MAX_CHARS = 100;
/** Keeps a TikTok sign-in state apart from a YouTube one in the shared state table. */
export const HIGHLIGHT_TIKTOK_STATE_HASH_PREFIX = 'tiktok:';

export const HIGHLIGHT_TIKTOK_AAD_CLIENT_SECRET = 'highlight-tiktok-app';
export const HIGHLIGHT_TIKTOK_AAD_REFRESH_TOKEN = 'highlight-tiktok-account';

export const HIGHLIGHT_TIKTOK_LOCK_PREFIX = 'highlight-tiktok:';
// invariant(math): longer than every request one send makes, so two holders never overlap.
export const HIGHLIGHT_TIKTOK_POST_LEASE_MS = 5 * 60_000;
// invariant(math): longer than the request timeout of the one refresh it protects.
export const HIGHLIGHT_TIKTOK_REFRESH_LEASE_MS = 30_000;
export const HIGHLIGHT_TIKTOK_REFRESH_WAIT_TRIES = 10;
// invariant(math): a token is renewed before the slowest request with it could outlive it.
export const HIGHLIGHT_TIKTOK_TOKEN_MARGIN_MS = 60_000;
// invariant(security): bounds the memory held by access tokens on one replica.
export const HIGHLIGHT_TIKTOK_TOKEN_CACHE_MAX = 1000;
// invariant(math): the page size of one pass; the rest is taken by the next tick.
export const HIGHLIGHT_TIKTOK_TICK_BATCH = 50;
// invariant(math): reads of one cancel; a second one covers a tick that claimed in between.
export const HIGHLIGHT_TIKTOK_CANCEL_PASSES = 3;
// invariant(wire): the list route answers at most this many posts.
export const HIGHLIGHT_TIKTOK_LIST_MAX = 200;
/** The most clips of one request (the policy's clip ceiling). */
// invariant(wire): the request body bound, equal to the policy ceiling on clips of one job.
export const HIGHLIGHT_TIKTOK_CLIPS_PER_REQUEST_MAX = 50;

/**
 * The files held for waiting posts, inside the clips volume (a directory beside it would be outside
 * every mount). The leading dot keeps it from being read as a job directory by any sweeper.
 */
export const HIGHLIGHT_TIKTOK_HOLDS_DIRECTORY = '.tiktok-holds';

/** A pull address starts with this, so it can never be read as a download token. */
export const HIGHLIGHT_TIKTOK_PULL_PREFIX = 'tt';
/** HMAC context: the pull key is derived from JWT_SECRET and used for nothing else. */
export const HIGHLIGHT_TIKTOK_PULL_CONTEXT = 'highlight-tiktok-pull.v1';

/** TikTok refused and said so: nothing was created, and it may answer differently later. */
export const HIGHLIGHT_TIKTOK_RETRYABLE_ERRORS: ReadonlySet<string> = new Set([
  'access_token_invalid',
  'rate_limit_exceeded',
  'reached_active_user_cap',
  'spam_risk_too_many_posts',
]);
/**
 * TikTok's answer to a public post from a client whose Content Posting API audit has not passed. It
 * means the admin `audited` switch was turned on too early: the switch is turned off again at once.
 */
export const HIGHLIGHT_TIKTOK_UNAUDITED_ERROR =
  'unaudited_client_can_only_post_to_private_accounts';
/** A post TikTok accepted and then failed: nothing was published, and these are worth another try. */
export const HIGHLIGHT_TIKTOK_RETRYABLE_FAIL_REASONS: ReadonlySet<string> = new Set([
  'internal',
  'video_pull_failed',
]);
/** TikTok's error words are passed on only in this shape. */
export const HIGHLIGHT_TIKTOK_CODE_PATTERN = /^[a-z0-9_.-]{1,100}$/iu;
// invariant(security): abuse throttle of the sign-in routes, fixed in the route decorator.
export const HIGHLIGHT_TIKTOK_OAUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };
// invariant(security): abuse throttle of the queue route, fixed in the route decorator.
export const HIGHLIGHT_TIKTOK_PUBLISH_THROTTLE = { default: { limit: 20, ttl: 60_000 } };
/** TikTok allows 20 creator questions a minute per token. */
// invariant(security): TikTok's own creator-info rate, fixed in the route decorator.
export const HIGHLIGHT_TIKTOK_CREATOR_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

/** The statuses of a post that still waits for TikTok: its file is held. */
export const HIGHLIGHT_TIKTOK_PENDING_STATUSES: readonly HighlightTiktokPostStatus[] = [
  HighlightTiktokPostStatus.QUEUED,
  HighlightTiktokPostStatus.POSTING,
  HighlightTiktokPostStatus.PROCESSING,
];
/** The statuses after which the held file has no further use. */
export const HIGHLIGHT_TIKTOK_DONE_STATUSES: readonly HighlightTiktokPostStatus[] = [
  HighlightTiktokPostStatus.PUBLISHED,
  HighlightTiktokPostStatus.FAILED,
  HighlightTiktokPostStatus.CANCELLED,
];

export const HIGHLIGHT_TIKTOK_POST_INCLUDE = {
  account: { select: { nickname: true } },
  clip: { select: { status: true } },
  job: { select: { status: true, clipsExpireAt: true, resultsWipedAt: true } },
} satisfies Prisma.HighlightTiktokPostInclude;

/** TikTok says this account may not post now. */
export const HIGHLIGHT_TIKTOK_CANNOT_POST_ERRORS: ReadonlySet<string> = new Set([
  'spam_risk_too_many_posts',
  'spam_risk_user_banned_from_posting',
  'reached_active_user_cap',
]);

/** TikTok's answer when the user took the grant away: connect again. */
export const HIGHLIGHT_TIKTOK_GRANT_GONE = 'invalid_grant';
export const HIGHLIGHT_TIKTOK_HOLD_EXTENSION = '.mp4';
/** While TikTok may still be downloading the held file. */
export const HIGHLIGHT_TIKTOK_PULLABLE_STATUSES: readonly HighlightTiktokPostStatus[] = [
  HighlightTiktokPostStatus.POSTING,
  HighlightTiktokPostStatus.PROCESSING,
  HighlightTiktokPostStatus.OUTCOME_UNKNOWN,
];
/** What the admin view shows before an app was ever saved. */
export const HIGHLIGHT_TIKTOK_NO_APP = {
  clientKey: null,
  clientSecretCipher: null,
  enabled: false,
  audited: false,
  updatedAt: null,
} as const;

export const HIGHLIGHT_TIKTOK_RENDITION_FILE_IDS = {
  videoAssetId: true,
  thumbnailAssetId: true,
  captionsAssetId: true,
} satisfies Prisma.HighlightRenditionSelect;

/** A rendition of one of these still has, or is about to have, a file of its clip. */
export const HIGHLIGHT_TIKTOK_LIVE_RENDITION_STATUSES: readonly HighlightRenditionStatus[] = [
  HighlightRenditionStatus.PENDING,
  HighlightRenditionStatus.RENDERING,
  HighlightRenditionStatus.READY,
];
