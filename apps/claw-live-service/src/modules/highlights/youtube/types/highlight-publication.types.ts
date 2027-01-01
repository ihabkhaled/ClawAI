import type {
  HighlightCreatePublicationRequest,
  HighlightErrorCode,
  HighlightPublishSchedule,
  HighlightRenditionAspect,
  HighlightVisibility,
} from '@claw/shared-types';

import type {
  HighlightClip,
  HighlightJob,
  HighlightPublication,
  HighlightPublicationCreateInput,
  HighlightPublicationStatus,
  HighlightPublicationUpdateInput,
  HighlightRendition,
  HighlightYoutubeAccount,
} from '../../../../generated/prisma';
import type {
  HIGHLIGHT_AUTO_JOB_COLUMNS,
  HIGHLIGHT_PUBLISH_CLIP_COLUMNS,
  HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS,
  HIGHLIGHT_PUBLISH_RENDITION_COLUMNS,
  HIGHLIGHT_PUBLISH_SOURCE_COLUMNS,
} from '../constants/highlight-publication-select.constants';
import type { HighlightProcessingVerdict } from '../enums/highlight-processing-verdict.enum';
import type { HighlightStoredAccount } from './highlight-youtube-account.types';

/** A clip with its finished files, newest first. */
type HighlightPublishClipFields = Pick<
  HighlightClip,
  (typeof HIGHLIGHT_PUBLISH_CLIP_COLUMNS)[number]
> & {
  renditions: Array<Pick<HighlightRendition, (typeof HIGHLIGHT_PUBLISH_RENDITION_COLUMNS)[number]>>;
};

type HighlightPublishJobFields = Pick<
  HighlightJob,
  | 'platform'
  | 'watchUrl'
  | 'sourceUrl'
  | (typeof HIGHLIGHT_PUBLISH_SOURCE_COLUMNS)[number]
  | (typeof HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS)[number]
>;

export type HighlightPublishClipRow = HighlightPublishClipFields & {
  job: HighlightPublishJobFields;
};

export type HighlightAutoJobRow = Pick<
  HighlightJob,
  (typeof HIGHLIGHT_AUTO_JOB_COLUMNS)[number]
> & {
  clips: Array<HighlightPublishClipFields & Pick<HighlightClip, 'explanation'>>;
};

export type HighlightAutoClipRow = HighlightAutoJobRow['clips'][number];

/** What a new upload takes from its clip, by hand or automatic. */
export type HighlightPublishableClip = Omit<HighlightAutoClipRow, 'explanation'>;

export type HighlightUploadRow = HighlightPublication & {
  account: HighlightYoutubeAccount | null;
  rendition: Pick<HighlightRendition, 'status' | 'videoAssetId'> & {
    clip: Pick<HighlightClip, 'status'>;
  };
  job: HighlightPublishJobFields & Pick<HighlightJob, 'status'>;
};

export type HighlightPublishSource = HighlightPublishClipRow['job'];

/** Where a job's video came from: all that says whether it is a YouTube link. */
export type HighlightSourceAddress = Pick<
  HighlightPublishSource,
  'platform' | 'watchUrl' | 'sourceUrl'
>;

/** A job's source address and the channel it was proven to belong to (null: not checked yet). */
export type HighlightOwnedSource = HighlightSourceAddress & { sourceChannelId: string | null };

/** The connected channel a YouTube-link source is checked against. */
export type HighlightOwnerCandidate = Pick<HighlightStoredAccount, 'id' | 'channelId'>;

/** One clip with the finished file that would be uploaded. */
export type HighlightPublishTarget = {
  clip: HighlightPublishClipRow;
  rendition: { id: string; videoAssetId: string | null };
};

/** The body as it arrives: the three declarations may be missing and are then refused by code. */
export type HighlightPublicationBody = Omit<
  HighlightCreatePublicationRequest,
  'madeForKids' | 'paidPromotion' | 'syntheticMedia'
> & {
  madeForKids?: boolean | null;
  paidPromotion?: boolean | null;
  syntheticMedia?: boolean | null;
};

export type HighlightJobPublicationBody = HighlightPublicationBody & { clipIds?: string[] };

export type HighlightClipPublishCommand = {
  userId: string;
  clipId: string;
  body: HighlightPublicationBody;
  idempotencyKey: string | undefined;
};

export type HighlightJobPublishCommand = {
  userId: string;
  jobId: string;
  body: HighlightJobPublicationBody;
  idempotencyKey: string | undefined;
};

export type HighlightDeclarations = {
  madeForKids: boolean;
  paidPromotion: boolean;
  syntheticMedia: boolean;
};

/** The three answers as they arrive, from a request or from a job's stored defaults. */
export type HighlightDeclarationAnswers = {
  madeForKids?: boolean | null;
  paidPromotion?: boolean | null;
  syntheticMedia?: boolean | null;
};

export type HighlightAutoPlan = HighlightDeclarations & {
  notifySubscribers: boolean;
  aspect: HighlightRenditionAspect;
};

/** Everything of a new publication that is not taken from the clip. */
export type HighlightPublicationChoice = HighlightDeclarations & {
  userId: string;
  accountId: string;
  aspect: HighlightRenditionAspect;
  visibility: HighlightVisibility;
  notifySubscribers: boolean;
  idempotencyKey: string;
  /** Only an upload made by hand can be scheduled. */
  schedule?: HighlightPublishSchedule;
};

/** The text sent to YouTube, exactly as stored on the clip. */
export type HighlightYoutubeText = {
  title: string;
  description: string;
  tags: string;
};

export type HighlightNewPublication = HighlightPublicationCreateInput;

export type HighlightPublicationPatch = HighlightPublicationUpdateInput;

/** Whose pending uploads are stopped: a deleted clip's or a deleted job's. */
export type HighlightPublicationStopScope = { clipId: string } | { jobId: string };

export type HighlightPublicationFence = {
  id: string;
  generation: number;
  owner: string;
};

/** A publication as the stop and cancel rules see it. */
export type HighlightStoppableRow = {
  id: string;
  status: HighlightPublicationStatus;
  generation: number;
  bytesSent: bigint;
  totalBytes: bigint | null;
  uploadSessionCipher: string | null;
  videoId: string | null;
};

export type HighlightPublicationRelease = {
  errorCode: HighlightErrorCode | null;
  nextAttemptAt: Date | null;
  waitingForQuota: boolean;
};

export type HighlightUploadCandidate = {
  id: string;
  userId: string;
  accountId: string | null;
  status: HighlightPublicationStatus;
  generation: number;
  createdAt: Date;
  /** Null for an unscheduled upload. */
  publishAt: Date | null;
};

export type HighlightUserUploadUsage = {
  insertCount: number;
  lastServedAt: Date;
};

export type HighlightQuotaRequest = {
  userId: string;
  day: string;
  projectCap: number;
  userCap: number;
};

export type HighlightClaimRequest = {
  candidate: HighlightUploadCandidate;
  owner: string;
  now: Date;
};

export type HighlightAutoAdmission = {
  account: HighlightStoredAccount;
  choice: HighlightPublicationChoice;
};

export type HighlightUploadedVideo = {
  videoId: string;
  verdict: HighlightProcessingVerdict;
  visibility: HighlightVisibility | null;
  totalBytes: bigint;
  nextPollAt: Date;
  now: Date;
};

export type HighlightExpiredRow = HighlightStoppableRow & { errorCode: string | null };
