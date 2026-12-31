import type {
  HighlightCreateTiktokPostsRequest,
  HighlightPolicySettings,
} from '@claw/shared-types';

import type {
  HighlightClip,
  HighlightJob,
  HighlightTiktokAccount,
  HighlightTiktokPost,
  HighlightTiktokPostCreateInput,
  HighlightTiktokPostStatus,
  HighlightTiktokPostUpdateInput,
} from '../../../../generated/prisma';
import type { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';

export type HighlightTiktokEndpoints = { authorizeUrl: string; apiOrigin: string };

export type HighlightTiktokTimings = {
  tickMs: number;
  requestTimeoutMs: number;
  statusPollMs: number;
  refreshWaitMs: number;
};

/**
 * OK: TikTok did it. REFUSED: TikTok answered that it did not, so nothing was created.
 * UNKNOWN: no usable answer; TikTok may or may not have done it.
 */
export type HighlightTiktokResult<T> =
  | { kind: HighlightTiktokResultKind.OK; value: T }
  | { kind: HighlightTiktokResultKind.REFUSED; code: string }
  | { kind: HighlightTiktokResultKind.UNKNOWN };

export type HighlightTiktokTokens = {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  openId: string;
  scopes: string[];
};

export type HighlightTiktokCreator = {
  nickname: string;
  username: string;
  avatarUrl: string | null;
  privacyOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoDurationSeconds: number;
};

export type HighlightTiktokPostStatusAnswer = {
  status: string;
  failReason: string | null;
  postId: string | null;
};

export type HighlightTiktokInitRequest = {
  title: string;
  privacyLevel: string;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  yourBrand: boolean;
  brandedContent: boolean;
  videoUrl: string;
};

export type HighlightTiktokCredentials = {
  clientKey: string;
  clientSecret: string;
  redirectUri: string;
  enabled: boolean;
  audited: boolean;
};

export type HighlightTiktokGate = {
  policy: HighlightPolicySettings;
  credentials: HighlightTiktokCredentials;
};

/** The policy's TikTok settings, each with its default applied (ADR-314). */
export type HighlightTiktokLimitValues = {
  maxGapMinutes: number;
  defaultGapMinutes: number;
  maxHoldHours: number;
  lateGraceMinutes: number;
  dailyPosts: number;
  maxAccounts: number;
  maxPendingPosts: number;
  maxHeldBytes: number;
  pullUrlMinutes: number;
  maxAttempts: number;
  processingTimeoutHours: number;
  retryDelayMinutes: number;
};

export type HighlightTiktokPlanRules = { graceMs: number; maxGapMs: number; dailyLimit: number };

export type HighlightTiktokPlanItem = { id: string; publishAt: Date };

export type HighlightTiktokPostRow = HighlightTiktokPost & {
  account: Pick<HighlightTiktokAccount, 'nickname'> | null;
  clip: Pick<HighlightClip, 'status'>;
  job: Pick<HighlightJob, 'status' | 'clipsExpireAt' | 'resultsWipedAt'>;
};

export type HighlightTiktokNewPost = HighlightTiktokPostCreateInput & {
  id: string;
  renditionId: string;
  publishAt: Date;
};

export type HighlightTiktokPostPatch = HighlightTiktokPostUpdateInput;

/** Who holds a post: every later write of the holder names the generation it claimed. */
export type HighlightTiktokFence = { id: string; generation: number; owner: string };

/** The columns a row holds while the fence's holder still owns it. */
export type HighlightTiktokHeldBy = {
  id: string;
  generation: number;
  leaseOwner: string;
  status: HighlightTiktokPostStatus;
};

export type HighlightTiktokCreateCommand = {
  userId: string;
  jobId: string;
  body: HighlightCreateTiktokPostsBody;
  idempotencyKey: string | undefined;
};

/** The body as it arrives: a missing consent is refused by its own code. */
export type HighlightCreateTiktokPostsBody = Omit<
  HighlightCreateTiktokPostsRequest,
  'consentAccepted'
> & { consentAccepted: boolean };

/** One clip that passed every check, with the file that will be held. */
export type HighlightTiktokTarget = {
  clipId: string;
  renditionId: string;
  assetId: string;
  title: string;
  durationMs: number;
  relativePath: string;
  bytes: number;
};

export type HighlightTiktokPullClaims = { postId: string; attempt: number; expiresAtMs: number };

export type HighlightTiktokAccountLink = {
  userId: string;
  openId: string;
  nickname: string;
  refreshTokenCipher: string;
};

export type HighlightTiktokCachedToken = {
  accessToken: string;
  tokenVersion: number;
  expiresAtMs: number;
};

/** A request that passed every check and waits for its times. */
export type HighlightTiktokQueueRequest = {
  command: HighlightTiktokCreateCommand;
  gate: HighlightTiktokGate;
  account: HighlightTiktokAccount;
  targets: readonly HighlightTiktokTarget[];
  key: string;
  requestHash: string;
};

/** One claimed post on its way to TikTok. */
export type HighlightTiktokSendContext = {
  post: HighlightTiktokPostRow;
  gate: HighlightTiktokGate;
  clock: HighlightTiktokClock;
  fence: HighlightTiktokFence;
};

/** The time now, as a tick sees it: it moves on while the tick waits for TikTok. */
export type HighlightTiktokClock = () => Date;

/** One call to TikTok, as the send history stores it. */
export type HighlightTiktokSendEntry = { id: string; openId: string; sentAt: Date };

export type HighlightTiktokCancelScope = { clipId: string } | { jobId: string };

export type HighlightTiktokRenditionFileIds = {
  videoAssetId: string | null;
  thumbnailAssetId: string | null;
  captionsAssetId: string | null;
};
