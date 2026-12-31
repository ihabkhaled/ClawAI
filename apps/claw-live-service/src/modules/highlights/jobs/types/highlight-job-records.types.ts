import type { HighlightErrorCode } from '@claw/shared-types';

import type {
  HighlightJob,
  HighlightJobCreateInput,
  HighlightJobModel,
  HighlightPickReplacement,
  HighlightResearchNote,
  HighlightStageRun,
} from '../../../../generated/prisma';
import type { HighlightAdmissionKind } from '../enums/highlight-admission-kind.enum';

/** `_count.clips` is the number of READY clips. */
export type HighlightJobSummaryRow = HighlightJob & { _count: { clips: number } };

export type HighlightJobDetailRow = HighlightJobSummaryRow & {
  models: HighlightJobModel[];
  pickReplacements: HighlightPickReplacement[];
  stageRuns: HighlightStageRun[];
  researchNotes: HighlightResearchNote[];
};

export type HighlightListPosition = {
  createdAt: Date;
  id: string;
};

/** What a user has already used of their plan, read inside the locked admission transaction. */
export type HighlightPlanUsage = {
  activeJobs: number;
  jobsToday: number;
  jobsThisMonth: number;
  storedBytes: bigint;
};

export type HighlightUsageWindow = {
  dayStart: Date;
  monthStart: Date;
};

export type HighlightNewJobData = Omit<
  HighlightJobCreateInput,
  'models' | 'userId' | 'idempotencyKey'
>;

export type HighlightNewJobModel = {
  position: number;
  provider: string;
  model: string;
  supportsVision: boolean;
};

export type HighlightNewAttestation = {
  version: string;
  sourceHash: string;
  locale: string | null;
};

export type HighlightAdmissionRequest = {
  userId: string;
  idempotencyKey: string;
  window: HighlightUsageWindow;
  data: HighlightNewJobData;
  models: HighlightNewJobModel[];
  attestation: HighlightNewAttestation | null;
  /** The plan-limit rule, applied to the usage read under the user's lock. */
  refuse: (usage: HighlightPlanUsage) => HighlightErrorCode | null;
};

export type HighlightAdmissionResult =
  | { kind: HighlightAdmissionKind.CREATED; jobId: string }
  | { kind: HighlightAdmissionKind.EXISTING; jobId: string; requestHash: string }
  | { kind: HighlightAdmissionKind.REFUSED; errorCode: HighlightErrorCode };

export type HighlightIdempotentJob = {
  id: string;
  requestHash: string;
};

export type HighlightResumeUpdate = {
  userId: string;
  jobId: string;
  approvedMaxMicroUsd: bigint;
  /** QUEUED when the job never started, else RUNNING. */
  hasStarted: boolean;
};
