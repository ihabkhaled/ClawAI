import type { PlatformContentBlockedReason } from '../../../common/enums/platform-content-blocked-reason.enum';
import type { PlatformContentProvenance } from '../../../common/enums/platform-content-provenance.enum';
import type { PlatformContentStatus } from '../../../common/enums/platform-content-status.enum';

/**
 * What research-service answers for one public page (ADR-271). Defined here because services share no code; the
 * shape is read defensively (`PlatformContentClient`) since it is another service's JSON.
 */
export type PlatformContentComment = { author?: string; text: string; publishedAt?: string };
export type PlatformContentTranscriptLine = { t?: number; text: string };

export type PlatformContentRecord = {
  platform: string;
  canonicalUrl: string;
  kind: string;
  title?: string;
  caption?: string;
  author?: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  transcript?: PlatformContentTranscriptLine[];
  imageNotes?: string[];
  comments: PlatformContentComment[];
  provenance: PlatformContentProvenance;
  warnings: string[];
};

export type PlatformContentOutcome =
  | { status: PlatformContentStatus.OK; record: PlatformContentRecord }
  | {
      status: PlatformContentStatus.BLOCKED;
      platform: string;
      reason: PlatformContentBlockedReason;
      message: string;
    }
  | { status: PlatformContentStatus.UNSUPPORTED; message: string }
  | { status: PlatformContentStatus.DISABLED; message: string };

/** The part of a platform record kept on the stored link (`StoredMediaLink.content`): small, bounded, still data. */
export type StoredPlatformContent = {
  provenance: PlatformContentProvenance;
  kind: string;
  publishedAt?: string;
  transcript: PlatformContentTranscriptLine[];
  imageNotes: string[];
  comments: PlatformContentComment[];
  warnings: string[];
};
