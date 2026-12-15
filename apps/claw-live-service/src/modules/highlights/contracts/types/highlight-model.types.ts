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
  /**
   * Idempotency id without an attempt number (see highlightModelRequestId). For a picked call at
   * most HIGHLIGHT_MODEL_REQUEST_ID_MAX_CHARS characters, because its repair call appends
   * HIGHLIGHT_MODEL_REPAIR_SUFFIX.
   */
  requestId: string;
  jobId: string;
  userId: string;
  stage: HighlightStage;
  prompt: HighlightModelPrompt;
  images: readonly HighlightModelImage[];
  /**
   * The reply is parsed and validated; anything else is INVALID_REPLY. The schema must accept its
   * own output: a picked reply is stored validated and parsed again when it is replayed.
   */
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
 * checks the pick's plan access and price. The gateway answers with the pick; when the pick itself
 * cannot answer it replaces it for the rest of the job (ADR-255), and the result's `provider` and
 * `model` say which model really answered.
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

/**
 * The job waits. CREDITS: an empty wallet. TOKENS: the user's token allowance has no room (chat's
 * `QUOTA_*` refusals, or a Free call's hold refused, ADR-257). APPROVED_CAP: the job's approved
 * maximum. All end the same way: the user resumes later.
 */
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
  /** Every platform model of the chain was refused for its key or credit: asking again cannot help. */
  isProviderRefused?: boolean;
  /**
   * ADR-255: set (to a code, never provider text) when the PICK itself failed: its provider or
   * model answered with an error, or its reply was unusable. Only then may the gateway replace the
   * pick. Absent for our own outages, plan refusals, caps and the user's wallet. It never leaves
   * the model gateway: the caller of `invokePicked` sees a result without it.
   */
  pickFault?: string;
  /**
   * ADR-305: the reply could not be read because it ran into the output limit. A picked call that sees it on the
   * first reply asks once more with more room. Never leaves the model gateway (the plain failure drops it).
   */
  cutOff?: boolean;
};

export type HighlightModelResult<TReply> =
  HighlightModelReply<TReply> | HighlightModelPaused | HighlightModelFailure;
