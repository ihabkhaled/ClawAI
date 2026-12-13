import type { HighlightAgreement } from '../enums/highlight-agreement.enum';
import type { HighlightBoundaryQuality } from '../enums/highlight-boundary-quality.enum';
import type { HighlightCategory } from '../enums/highlight-category.enum';
import type { HighlightClipEditStatus } from '../enums/highlight-clip-edit-status.enum';
import type { HighlightClipFraming } from '../enums/highlight-clip-framing.enum';
import type { HighlightClipStatus } from '../enums/highlight-clip-status.enum';
import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightMediaDisposition } from '../enums/highlight-media-disposition.enum';
import type { HighlightMediaKind } from '../enums/highlight-media-kind.enum';
import type { HighlightModerationFlag } from '../enums/highlight-moderation-flag.enum';
import type { HighlightRenditionAspect } from '../enums/highlight-rendition-aspect.enum';
import type { HighlightRenditionStatus } from '../enums/highlight-rendition-status.enum';
import type { HighlightVerificationStatus } from '../enums/highlight-verification-status.enum';
import type { Locale } from '../enums/locale.enum';
import type { HighlightPublicationView } from './highlight-publication.type';

export type HighlightRenditionView = {
  id: string;
  aspect: HighlightRenditionAspect;
  renderVersion: number;
  status: HighlightRenditionStatus;
  width: number | null;
  height: number | null;
  sizeBytes: number | null;
  durationMs: number | null;
  hasThumbnail: boolean;
  errorCode: HighlightErrorCode | null;
};

/** One judge model's opinion of a clip. */
export type HighlightClipVoteView = {
  position: number;
  provider: string;
  model: string;
  /** 0 to 100. A model opinion, not a view forecast. */
  score: number;
  category: HighlightCategory | null;
  comment: string | null;
};

/** A moment of the source that supports a claim about the clip. */
export type HighlightEvidenceView = {
  atMs: number;
  note: string | null;
};

export type HighlightClipExplanation = {
  /** Model text in the job's output language: render as plain text. */
  reason: string;
  evidence: HighlightEvidenceView[];
  proposedBy: number;
  jurorCount: number;
  agreement: HighlightAgreement | null;
  boundary: HighlightBoundaryQuality | null;
  verification: HighlightVerificationStatus | null;
  flags: HighlightModerationFlag[];
  votes: HighlightClipVoteView[];
};

export type HighlightClipView = {
  id: string;
  jobId: string;
  rank: number;
  startMs: number;
  endMs: number;
  category: HighlightCategory;
  status: HighlightClipStatus;
  /** At most 100 characters. */
  title: string;
  /** At most 5000 UTF-8 bytes. */
  description: string;
  /** One comma-separated string, at most 500 characters. */
  tags: string;
  language: Locale;
  /** Optimistic-lock version of title, description and tags. */
  copyVersion: number;
  editedByUser: boolean;
  /** 0 to 100, or null before judging. */
  score: number | null;
  explanation: HighlightClipExplanation | null;
  renditions: HighlightRenditionView[];
  publications: HighlightPublicationView[];
  expiresAt: string | null;
  /** The newest re-cut the owner asked for, or null. Absent from an older server. */
  latestEdit?: HighlightClipEditView | null;
  /**
   * Until when this clip can be re-cut: the source video is still kept. Null when it cannot.
   * Absent from an older server.
   */
  editableUntil?: string | null;
  /** The length of the source video: a re-cut cannot end after it. Absent from an older server. */
  sourceDurationMs?: number;
};

/**
 * `POST /highlights/clips/:id/edits`: cut this clip again from the source with a new start and end,
 * shape, framing and caption choice. The finished file is a new version of that shape.
 */
export type HighlightClipEditRequest = {
  /** Source time in milliseconds. The new range must overlap the clip. */
  startMs: number;
  endMs: number;
  aspect: HighlightRenditionAspect;
  framing: HighlightClipFraming;
  /** Whether the words are burned into the picture. The subtitle file is made either way. */
  captions: boolean;
};

export type HighlightClipEditView = HighlightClipEditRequest & {
  id: string;
  status: HighlightClipEditStatus;
  errorCode: HighlightErrorCode | null;
  createdAt: string;
};

/** `GET /highlights/jobs/:id/clips` */
export type HighlightClipListResponse = {
  items: HighlightClipView[];
};

/** `PATCH /highlights/clips/:id`. A stale `copyVersion` is a 409. */
export type HighlightUpdateClipRequest = {
  copyVersion: number;
  title?: string;
  description?: string;
  tags?: string;
};

/** `POST /highlights/clips/:id/media-tokens` */
export type HighlightMediaTokenRequest = {
  kind: HighlightMediaKind;
  aspect: HighlightRenditionAspect;
  disposition: HighlightMediaDisposition;
};

export type HighlightMediaTokenResponse = {
  /**
   * Same-origin path `/api/v1/highlights/media/<token>`; one asset. A playback link lasts 10 minutes,
   * a download link 60 so an interrupted download can resume (HTTP Range).
   */
  url: string;
  expiresAt: string;
};

/** One moment the judges rated below the quality bar, offered as a "maybe" (rendered only on a pick). */
export type HighlightMaybeView = {
  /** The candidate's id: `POST /highlights/jobs/:id/maybes/:candidateId/pick` takes it. */
  id: string;
  startMs: number;
  endMs: number;
  category: HighlightCategory;
  /** 0 to 100, the judges' score. Below the bar by definition. */
  score: number;
  /** Model text in the job's output language: render as plain text. */
  reason: string;
  jurorCount: number;
};

/** `GET /highlights/jobs/:id/maybes` */
export type HighlightMaybeListResponse = {
  items: HighlightMaybeView[];
  /** Clip places left: the clips asked for minus the clips the job has. */
  openPlaces: number;
  /** True only while the job is finished, its source video is kept and its results are live. */
  canPick: boolean;
  /** What rendering one picked maybe costs, in micro-USD (the plan's price per file, per shape). */
  pickCostMicroUsd: number;
  approvedMaxMicroUsd: number;
  chargedMicroUsd: number;
  /**
   * The approved maximum the job needs for one more pick, or null when the current one covers it.
   * When set, the pick must carry an `approvedMaxMicroUsd` of at least this much.
   */
  requiredApprovedMaxMicroUsd: number | null;
};

/** `POST /highlights/jobs/:id/maybes/:candidateId/pick` */
export type HighlightPickMaybeRequest = {
  /** A higher approved maximum, when the job's own does not cover the pick. Never lower. */
  approvedMaxMicroUsd?: number;
};
