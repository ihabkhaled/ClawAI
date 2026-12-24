import type { VideoProjectDispatchInput } from './video-project-dispatch.types';

/** The body chat-service sends to image-service's internal video route (ADR-137). */
export type VideoGenerateRequest = {
  prompt: string;
  provider: string;
  model: string;
  userId: string;
  isAutoMode: boolean;
  /** Whole seconds exactly as the user asked; absent means the admin default (image-service decides). */
  durationSeconds?: number;
  aspectRatio: string;
  /** The short side in pixels exactly as the user asked ("480p"); absent means the admin default. */
  heightPixels?: number;
  threadId?: string;
  userMessageId?: string;
  /** Image-to-video: the file-service id of the attached image the clip starts from. */
  sourceFileId?: string;
  /** The user's own words when `prompt` was rewritten by the planner. */
  originalPrompt?: string;
};

/** Who answers the turn and when it began; every reply of the video manager carries it. */
export type VideoTurnIdentity = {
  provider: string;
  model: string;
  startTime: number;
  usedFallback: boolean;
};

/** One chat turn that asks for a video. */
export type VideoTurnInput = VideoProjectDispatchInput & { isAutoMode: boolean };

/** The planner's reading of one request. */
export type PlannedVideoShot = {
  prompt: string;
  severalScenes: boolean;
};

export type VideoGenerateResponse = {
  generationId: string;
  status: string;
  provider: string;
  model: string;
};
