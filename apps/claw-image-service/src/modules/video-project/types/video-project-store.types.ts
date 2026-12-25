import type {
  Prisma,
  VideoProject,
  VideoProjectKind,
  VideoProjectStep,
  VideoShot,
  VideoShotKind,
  VideoShotStatus,
} from '../../../generated/prisma';

/** The columns a shot move may write besides its status. */
export type ShotChange = Omit<Prisma.VideoShotUpdateManyMutationInput, 'status'>;

export type VideoProjectWithShots = VideoProject & { shots: VideoShot[] };

export interface NewShotRow {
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
  /** A row made from a kept shot of an earlier project: finished, nothing to buy. */
  reused?: {
    outputFileId: string;
    outputBytes: number | null;
    outputMs: number | null;
    keepUntil: Date | null;
  };
}

export interface NewProject {
  userId: string;
  workspaceId?: string | null;
  assistantMessageId?: string | null;
  threadId?: string | null;
  messageId?: string | null;
  idempotencyKey?: string | null;
  kind: VideoProjectKind;
  title?: string | null;
  spec: unknown;
  shape: string;
  height: number;
  fps: number;
  targetSeconds: number;
  language?: string | null;
  captions?: boolean;
  retryOfId?: string | null;
  payer?: string | null;
  endCard?: boolean;
  quotedMicroUsd: number;
  quoteExpiresAt: Date;
  shots: NewShotRow[];
}

export type ProjectOutcome = {
  status: 'COMPLETED' | 'FAILED' | 'STOPPED';
  errorCode?: string | null;
  errorMessage?: string | null;
  outputFileId?: string | null;
  outputMs?: number | null;
  shotsKeepUntil?: Date | null;
};

export interface ShotStored {
  outputFileId: string;
  outputBytes: number;
  outputMs: number;
  keepUntil: Date;
  vendorCostMicroUsd: number;
  height?: number | null;
}

/**
 * Every write the runner, the service and the worker make. The Prisma repository implements it; the specs implement
 * it in memory, so the state machine is tested without a database. Every state change is a compare-and-set: it
 * answers false when the row was not in a state that may make that move.
 */
/** The per-user limits a Start is admitted under. */
export interface StartLimits {
  perUserAtOnce: number;
  freePerMonth: number;
  /** Free videos are counted from here: the start of the month. */
  freeSince: Date;
}

/** `unchanged` = not a draft with a valid price any more, so another Start already dealt with it. */
export type StartOutcome = 'started' | 'unchanged' | 'busy' | 'freeUsed';

export interface VideoProjectStore {
  create(data: NewProject): Promise<VideoProjectWithShots>;
  findByIdForUser(id: string, userId: string): Promise<VideoProjectWithShots | null>;
  findById(id: string): Promise<VideoProjectWithShots | null>;
  findByKey(userId: string, key: string): Promise<VideoProjectWithShots | null>;
  listForUser(userId: string, take: number, afterId?: string): Promise<VideoProject[]>;
  confirmStart(id: string, userId: string, now: Date, limits: StartLimits): Promise<StartOutcome>;
  requestStop(id: string, userId: string, now: Date): Promise<boolean>;
  claimLease(id: string, owner: string, now: Date, ttlSeconds: number): Promise<boolean>;
  renewLease(id: string, owner: string, now: Date, ttlSeconds: number): Promise<boolean>;
  releaseLease(id: string, owner: string): Promise<void>;
  advanceStep(
    id: string,
    owner: string,
    now: Date,
    from: VideoProjectStep,
    to: VideoProjectStep,
  ): Promise<boolean>;
  finish(id: string, owner: string, now: Date, outcome: ProjectOutcome): Promise<boolean>;
  /** Keeps the joined file on the project before the check, so a restart after the join never joins twice. */
  setOutput(id: string, owner: string, fileId: string, ms: number | null): Promise<boolean>;
  closeExpiredDraft(id: string, now: Date): Promise<boolean>;
  findNeedingWorker(now: Date, take: number): Promise<VideoProjectWithShots[]>;
  findExpiredDrafts(cutoff: Date, take: number): Promise<VideoProject[]>;
  countActiveForUser(userId: string): Promise<number>;
  countFreeSince(userId: string, since: Date): Promise<number>;
  countQueued(): Promise<number>;
  queuePositionOf(id: string, confirmedAt: Date): Promise<number>;
  platformSpendMicroSince(since: Date): Promise<number>;
  countVendorShotsSince(provider: string, since: Date): Promise<number>;
  incrementAssembleAttempts(id: string): Promise<void>;
  addPlatformCost(id: string, microUsd: number): Promise<void>;
  addVendorCost(id: string, microUsd: number): Promise<void>;
  recordMoney(id: string, chargedMicroUsd: number, refundedMicroUsd: number): Promise<void>;
  recordRefund(id: string, refundMicroUsd: number, reason: string): Promise<boolean>;
  linkAssistantMessage(id: string, userId: string, assistantMessageId: string): Promise<boolean>;

  claimShot(shotId: string): Promise<boolean>;
  markRunning(shotId: string, now: Date): Promise<boolean>;
  setProviderOperation(shotId: string, operationId: string): Promise<boolean>;
  /** The pay-as-you-go hold the seam took for this try, saved the moment it exists. */
  setHold(shotId: string, reservationId: string): Promise<boolean>;
  markStored(shotId: string, stored: ShotStored): Promise<boolean>;
  markFailed(shotId: string, errorCode: string): Promise<boolean>;
  remake(shotId: string, maxRemakes: number): Promise<boolean>;
  nextRung(
    shotId: string,
    rung: { rung: number; provider: string; model: string; priceKey: string; height: number },
  ): Promise<boolean>;
  skip(shotId: string, errorCode?: string | null): Promise<boolean>;
  settleShot(
    shotId: string,
    projectId: string,
    chargedMicroUsd: number,
    vendorCostMicroUsd: number,
  ): Promise<boolean>;
  createDrawnFallback(
    projectId: string,
    userId: string,
    from: { sceneId: string; position: number; seconds: number; height: number | null },
  ): Promise<VideoShot>;

  findKeptShotsExpired(
    now: Date,
    take: number,
  ): Promise<{ id: string; userId: string; outputFileId: string | null }[]>;
  forgetPurgedShots(shotIds: readonly string[]): Promise<number>;
}

export type ShotStatusList = readonly VideoShotStatus[];
