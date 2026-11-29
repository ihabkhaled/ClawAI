import type {
  HighlightErrorCode,
  HighlightPauseReason,
  HighlightPolicyConfig,
  HighlightStage,
} from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightModelResultKind } from '../enums/highlight-model-result-kind.enum';
import type { HighlightPlatformChain } from '../enums/highlight-platform-chain.enum';

/** A JPEG frame or contact sheet (HIGHLIGHT_MODEL_* caps). */
export type HighlightModelImage = {
  base64: string;
};

/**
 * Source speech, on-screen text, frames and web text go into `user` as delimited untrusted data.
 * `system` never contains them.
 */
export type HighlightModelPrompt = {
  system: string;
  user: string;
};

export type HighlightModelRequest<TReply> = {
  /** Idempotency id without an attempt number (see highlightModelRequestId). */
  requestId: string;
  jobId: string;
  userId: string;
  stage: HighlightStage;
  prompt: HighlightModelPrompt;
  images: readonly HighlightModelImage[];
  /** The reply is parsed and validated; anything else is INVALID_REPLY. */
  schema: z.ZodType<TReply>;
  maxOutputTokens: number;
  signal: AbortSignal;
};

/** A platform-paid call: walks one policy chain and writes a HighlightProviderCost row. */
export type HighlightPlatformModelRequest<TReply> = HighlightModelRequest<TReply> & {
  chain: HighlightPlatformChain;
  policy: HighlightPolicyConfig;
};

/**
 * A call to one of the user's picks, billed as HIGHLIGHT_MODELS through chat-service. Admission
 * checks the pick's plan access and price. No other model is ever substituted.
 */
export type HighlightPickedModelRequest<TReply> = HighlightModelRequest<TReply> & {
  position: number;
  provider: string;
  model: string;
};

export type HighlightModelReply<TReply> = {
  kind: HighlightModelResultKind.OK;
  value: TReply;
  provider: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Null when unknown: unknown is not zero. */
  costMicroUsd: bigint | null;
  /**
   * What counted against the job's approved maximum: the disclosed cost, or the reserved maximum
   * when the cost was not disclosed. Always 0n for a platform-paid call.
   */
  chargedMicroUsd: bigint;
  /**
   * True when this is the stored record of an earlier call with the same requestId: nothing was
   * called and nothing new was charged. `chargedMicroUsd` then repeats the original amount, which
   * the job's total already holds, so a caller adds it once only.
   */
  replayed: boolean;
};

export type HighlightModelPaused = {
  kind: HighlightModelResultKind.PAUSED;
  reason: HighlightPauseReason;
};

export type HighlightModelFailure = {
  kind:
    | HighlightModelResultKind.TRANSIENT
    | HighlightModelResultKind.INVALID_REPLY
    | HighlightModelResultKind.REFUSED;
  errorCode: HighlightErrorCode;
};

export type HighlightModelResult<TReply> =
  HighlightModelReply<TReply> | HighlightModelPaused | HighlightModelFailure;
