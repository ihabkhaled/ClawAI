import type { HighlightAgreement } from '../enums/highlight-agreement.enum';
import type { HighlightBoundaryQuality } from '../enums/highlight-boundary-quality.enum';
import type { HighlightCategory } from '../enums/highlight-category.enum';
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
  /** Same-origin path `/api/v1/highlights/media/<token>`; one asset, 10 minutes. */
  url: string;
  expiresAt: string;
};
