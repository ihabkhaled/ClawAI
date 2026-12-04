import type {
  HighlightAspect,
  HighlightCategory,
  HighlightPublishSettings,
  HighlightSourceKind,
  Locale,
} from '@claw/shared-types';

import type { LivePlatform } from '../../../../generated/prisma';
import type { HighlightResearchBrief } from '../schemas/highlight-research-brief.schema';

/** The fencing token a worker holds for one claimed job. */
export type HighlightJobLease = {
  jobId: string;
  generation: number;
  owner: string;
};

/** One of the job's picks. Position 0 leads and writes the copy. */
export type HighlightJobPick = {
  position: number;
  provider: string;
  model: string;
  supportsVision: boolean;
};

/**
 * What `highlight_jobs.publish_defaults` holds: the upload declarations only. Visibility,
 * auto-upload and the account are their own columns (the single source of truth), so the two can
 * never disagree. `HighlightJobRuntime.publish` is built from the three columns plus this JSON.
 * The three declarations are null until the user answers them; auto-upload needs all three.
 */
export type HighlightPublishDeclarations = Pick<
  HighlightPublishSettings,
  'madeForKids' | 'paidPromotion' | 'syntheticMedia' | 'notifySubscribers'
>;

/**
 * The job as a stage handler sees it, read when the stage starts. `contextBrief` is what RESEARCH
 * stored, validated with `highlightResearchBriefSchema` when the job is loaded (an invalid or absent
 * brief is null); it is still untrusted data and never a prompt instruction.
 */
export type HighlightJobRuntime = {
  id: string;
  userId: string;
  planSlug: string;
  policyVersion: number;
  /** PRIVATE: may carry a share token. Never log it or put it in a prompt. */
  sourceUrl: string;
  sourceIdentity: string;
  platform: LivePlatform;
  watchUrl: string;
  /** Absent reads as LINK. UPLOAD: ACQUIRE copies the uploaded file and never calls the download tool. */
  sourceKind?: HighlightSourceKind;
  /** The upload an UPLOAD job reads. */
  sourceUploadId?: string | null;
  title: string | null;
  durationMs: number;
  outputLanguage: Locale;
  aspect: HighlightAspect;
  clipCount: number;
  clipMinMs: number;
  clipMaxMs: number;
  categories: readonly HighlightCategory[];
  userNote: string | null;
  /** The user's wording request (ADR-270): language, dialect, tone and style only. */
  styleInstructions?: string | null;
  /** Built from the visibility, autoUpload and youtubeAccountId columns plus publishDefaults. */
  publish: HighlightPublishSettings;
  approvedMaxMicroUsd: bigint;
  picks: readonly HighlightJobPick[];
  contextBrief: HighlightResearchBrief | null;
  sourceExpiresAt: Date | null;
  createdAt: Date;
};
