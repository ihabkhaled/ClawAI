import type { VideoSettlement } from './video-generation.types';

/** What one vendor accepts for one clip of one model (see `VIDEO_MODEL_LIMIT_RULES`). */
export type VideoModelLimitRule = {
  provider: string;
  /** The bare model id, or a prefix of it (`gemini-omni`). */
  model: string;
  minSeconds: number;
  maxSeconds: number;
  heights: readonly number[];
  shapes: readonly string[];
};

/** What the admin settings allow on top of what a vendor accepts. */
export type VideoAdminCaps = {
  /** The longest a user may ask for (media.video.maxSeconds). */
  maxSeconds: number;
  /** The largest height offered (media.video.maxHeight). */
  maxHeight: number;
  /** The shapes the admin switched on. */
  shapes: readonly string[];
};

/** The shot-level answer of `describeModel`: what a model can do, and the row it is metered on. */
export type VideoShotLimits = {
  provider: string;
  model: string;
  minSeconds: number;
  maxSeconds: number;
  heights: readonly number[];
  shapes: readonly string[];
  /** The row the call is metered on, for the size asked, for example `gemini-omni-1.2-flash@720p`. */
  priceKey: string;
};

/** A refusal said in words, with the nearest value the vendor takes. */
export type VideoShotRefusal = {
  code: 'VIDEO_LENGTH_NOT_SUPPORTED' | 'VIDEO_SHAPE_NOT_SUPPORTED' | 'VIDEO_SIZE_NOT_SUPPORTED';
  message: string;
  allowed: number | string;
};

/** One shot of a project: one clip from one vendor. See VIDEO-SEAM.md. */
export type VideoShotRequest = {
  /** The stable id of the shot (the VideoShot row id). The credit hold uses `video-shot:<shotId>`. */
  shotId: string;
  userId: string;
  provider: string;
  model: string;
  prompt: string;
  durationSeconds: number;
  aspectRatio: string;
  /** The SHORT side in pixels (480, 720, 1080 ...). */
  heightPixels: number;
  /** Image-to-video: a file-service id the user owns. */
  sourceFileId?: string;
  /** Pictures of the same character or place: file-service ids the user owns. */
  referenceFileIds?: readonly string[];
  /** Set on a restart: the vendor job id saved from `onOperation`; then no new vendor job is started. */
  resumeOperationId?: string;
  /**
   * Epoch ms the shot was created or submitted (the stored row's time). Needed with `resumeOperationId`: it
   * tells how long the hold has been held. Without it a restarted shot is finalized, not waited on.
   */
  heldSince?: number;
};

export type VideoShotHooks = {
  isCancelled: () => Promise<boolean>;
  onHold: (reservationId: string) => Promise<void>;
  onOperation: (operationId: string) => Promise<void>;
};

export type VideoShotResult = {
  fileId: string;
  sizeBytes: number;
  mimeType: 'video/mp4';
  durationSeconds: number;
  latencyMs: number;
  priceKey: string;
  settlement: VideoSettlement;
};
