import type {
  ContentSafetyCategory,
  ContentSafetyNoAnswerPolicy,
  ContentSafetySurface,
  ContentSafetyVerdictKind,
} from '../enums/content-safety.enums';

/** One remembered answer and when it expires (milliseconds since the epoch). */
export type ContentSafetyCacheLimits = {
  maxEntries: number;
  ttlMs: number;
};

export type ContentSafetyCacheEntry = { verdict: ContentSafetyVerdict; expiresAt: number };

/** A reference picture handed to the judge: bytes as base64 and their type. */
export type ContentSafetyPicture = { base64: string; mimeType?: string };

/**
 * Everything one request says: the user's words, any scene prompts, and the pictures it carries.
 * `requestId` and `userId` are for the log line only; the words are never logged.
 */
export type ContentSafetyRequest = {
  surface: ContentSafetySurface;
  userId: string;
  requestId?: string;
  texts: readonly string[];
  pictures?: readonly ContentSafetyPicture[];
  /** Pictures only continue on a missing answer; video refuses. */
  onNoAnswer: ContentSafetyNoAnswerPolicy;
};

export type ContentSafetyVerdict =
  | { kind: ContentSafetyVerdictKind.ALLOWED }
  | { kind: ContentSafetyVerdictKind.REFUSED; category: ContentSafetyCategory }
  | { kind: ContentSafetyVerdictKind.NO_ANSWER; reason: string };

/** What the judge returns for one request: how sure it is of each question, 0 to 1. */
export type ContentJudgeAnswer =
  | { answered: true; minor: number; realPersonSexual: number; costMicroUsd: number | null }
  | { answered: false; reason: string };

export type ContentJudgeInput = {
  texts: readonly string[];
  pictures: readonly ContentSafetyPicture[];
  model: string;
  timeoutMs: number;
  /** How long the key lookup may take (`media.safety.connectorTimeoutSeconds`). */
  connectorTimeoutMs: number;
};

/** The one thing the service needs from a judge, so tests plug in a fake. */
export interface ContentJudgePort {
  judge(input: ContentJudgeInput): Promise<ContentJudgeAnswer>;
}

/**
 * The small door other modules (the video project, the clip and picture paths) call. It resolves when the request is
 * allowed (or the judge was silent and the policy says continue) and throws a `BusinessException` otherwise.
 */
export interface ContentSafetyPort {
  assertAllowed(request: ContentSafetyRequest): Promise<void>;
  check(request: ContentSafetyRequest): Promise<ContentSafetyVerdict>;
}
