import type { HighlightActivityKind } from '../enums/highlight-activity-kind.enum';
import type { HighlightClipStatus } from '../enums/highlight-clip-status.enum';
import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightEventType } from '../enums/highlight-event-type.enum';
import type { HighlightJobStatus } from '../enums/highlight-job-status.enum';
import type { HighlightPauseReason } from '../enums/highlight-pause-reason.enum';
import type { HighlightPublicationStatus } from '../enums/highlight-publication-status.enum';
import type { HighlightRenditionAspect } from '../enums/highlight-rendition-aspect.enum';
import type { HighlightRenditionStatus } from '../enums/highlight-rendition-status.enum';
import type { HighlightStage } from '../enums/highlight-stage.enum';
import type { HighlightStageStatus } from '../enums/highlight-stage-status.enum';
import type { HighlightJobDetail } from './highlight-job.type';

// SSE contract of `GET /highlights/jobs/:id/stream`. The first frame is a
// `job.snapshot` read from the database. A client ignores a frame whose `seq` is
// not greater than the last one it applied, and a snapshot replaces its state.
// Every frame other than the snapshot is at most 8 KB.

export type HighlightJobSnapshotData = {
  job: HighlightJobDetail;
};

export type HighlightJobStatusData = {
  status: HighlightJobStatus;
  progressPercent: number;
  pauseReason: HighlightPauseReason | null;
  failureCode: HighlightErrorCode | null;
};

export type HighlightStageProgressData = {
  stage: HighlightStage;
  status: HighlightStageStatus;
  unitsDone: number;
  unitsTotal: number;
  /** Whole-job percentage; never goes down. */
  progressPercent: number;
  /** 0..1 inside one ACQUIRE or RENDER unit, at most once a second. */
  fraction: number | null;
};

export type HighlightActivityData = {
  stage: HighlightStage;
  kind: HighlightActivityKind;
  /** Untrusted text (a research query or page title): render as plain text. */
  text: string | null;
  host: string | null;
  url: string | null;
};

export type HighlightRenditionState = {
  aspect: HighlightRenditionAspect;
  status: HighlightRenditionStatus;
};

/** The client refetches the clip; the frame stays small. */
export type HighlightClipUpdatedData = {
  clipId: string;
  rank: number;
  status: HighlightClipStatus;
  renditions: HighlightRenditionState[];
};

export type HighlightBillingUpdatedData = {
  chargedMicroUsd: number;
  approvedMaxMicroUsd: number;
};

export type HighlightPublicationUpdatedData = {
  publicationId: string;
  clipId: string;
  status: HighlightPublicationStatus;
  progressPercent: number;
  errorCode: HighlightErrorCode | null;
  videoId: string | null;
};

export type HighlightStreamEnvelope<TType extends HighlightEventType, TData> = {
  /** `<jobId>:<seq>`, also the SSE `id` used by `Last-Event-ID`. */
  id: string;
  seq: number;
  jobId: string;
  type: TType;
  at: string;
  data: TData;
};

export type HighlightStreamEvent =
  | HighlightStreamEnvelope<HighlightEventType.JOB_SNAPSHOT, HighlightJobSnapshotData>
  | HighlightStreamEnvelope<HighlightEventType.JOB_STATUS, HighlightJobStatusData>
  | HighlightStreamEnvelope<HighlightEventType.STAGE_PROGRESS, HighlightStageProgressData>
  | HighlightStreamEnvelope<HighlightEventType.ACTIVITY, HighlightActivityData>
  | HighlightStreamEnvelope<HighlightEventType.CLIP_UPDATED, HighlightClipUpdatedData>
  | HighlightStreamEnvelope<HighlightEventType.BILLING_UPDATED, HighlightBillingUpdatedData>
  | HighlightStreamEnvelope<
      HighlightEventType.PUBLICATION_UPDATED,
      HighlightPublicationUpdatedData
    >;
