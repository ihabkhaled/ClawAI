import type {
  VideoProjectKind,
  VideoProjectStatus,
  VideoProjectStep,
  VideoShotKind,
  VideoShotStatus,
} from '../../../generated/prisma';
import type { LeaseRefusal, ProjectEndingOutcome, ShotAction } from '../enums/video-project.enums';

export type VideoProjectState = {
  id: string;
  status: VideoProjectStatus;
  step: VideoProjectStep;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  stopRequestedAt: Date | null;
  shotsKeepUntil: Date | null;
  assembleAttempts: number;
  quotedMicroUsd: number;
  chargedMicroUsd: number;
};

export type VideoShotState = {
  id: string;
  sceneId: string;
  kind: VideoShotKind;
  status: VideoShotStatus;
  holdReservationId: string | null;
  holdExpiresAt: Date | null;
  providerOperationId: string | null;
  vendorCalledAt: Date | null;
  remakes: number;
  quotedMicroUsd: number;
  chargedMicroUsd: number;
  vendorCostMicroUsd: number;
  keepUntil: Date | null;
};

export type ShotPlanItem = { shotId: string; action: ShotAction };

export type ResumePlanInput = {
  project: VideoProjectState;
  shots: readonly VideoShotState[];
  now: Date;
  maxRemakesPerShot: number;
};

export type ResumePlan = {
  stopping: boolean;
  step: VideoProjectStep;
  shotActions: ShotPlanItem[];
  stepComplete: boolean;
};

export type LeaseClaim =
  { ok: true; expiresAt: Date; takenOver: boolean } | { ok: false; reason: LeaseRefusal };

export type ProjectEndingInput = {
  project: VideoProjectState;
  shots: readonly VideoShotState[];
  now: Date;
  maxAssembleAttempts: number;
};

export type ProjectEnding =
  | { outcome: ProjectEndingOutcome.RETRY_ASSEMBLE }
  | {
      outcome: ProjectEndingOutcome.REFUND_NO_VIDEO;
      refundMicroUsd: number;
      platformLossMicroUsd: number;
    };

export type VideoExportShotInput = {
  sceneId: string;
  position: number;
  kind: VideoShotKind;
  status: VideoShotStatus;
  seconds: number;
  height: number | null;
  prompt: string | null;
  chargedMicroUsd: number;
  outputFileId: string | null;
  createdAt: Date;
};

export type VideoExportProjectInput = {
  id: string;
  status: VideoProjectStatus;
  step: VideoProjectStep;
  kind: VideoProjectKind;
  spec: unknown;
  shape: string;
  height: number;
  fps: number;
  targetSeconds: number;
  language: string | null;
  quotedMicroUsd: number;
  chargedMicroUsd: number;
  refundedMicroUsd: number;
  outputFileId: string | null;
  outputMs: number | null;
  createdAt: Date;
  completedAt: Date | null;
  shots: readonly VideoExportShotInput[];
};

export type VideoExportShot = Omit<VideoExportShotInput, 'createdAt'> & { createdAt: string };

export type VideoExportProject = Omit<
  VideoExportProjectInput,
  'createdAt' | 'completedAt' | 'shots'
> & {
  createdAt: string;
  completedAt: string | null;
  shots: VideoExportShot[];
};

export type VideoProjectExport = {
  version: number;
  exportedAt: string;
  projects: VideoExportProject[];
};

export type CreateVideoProjectData = {
  userId: string;
  workspaceId?: string | null;
  threadId?: string | null;
  messageId?: string | null;
  assistantMessageId?: string | null;
  idempotencyKey?: string | null;
  kind: VideoProjectKind;
  spec: unknown;
  shape: string;
  height: number;
  fps: number;
  targetSeconds: number;
  language?: string | null;
  quotedMicroUsd: number;
  quoteExpiresAt: Date;
  shots: CreateVideoShotData[];
};

export type CreateVideoShotData = {
  sceneId: string;
  position: number;
  kind: VideoShotKind;
  provider?: string | null;
  model?: string | null;
  priceKey?: string | null;
  seconds: number;
  height?: number | null;
  prompt?: string | null;
  referenceFileIds?: string[];
  quotedMicroUsd: number;
};

export type LeaseFields = Pick<VideoProjectState, 'status' | 'leaseOwner' | 'leaseExpiresAt'>;
