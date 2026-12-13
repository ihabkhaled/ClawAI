import {
  HighlightActivityKind,
  HighlightClipStatus,
  HighlightErrorCode,
  HighlightEventType,
  HighlightJobStatus,
  HighlightPauseReason,
  HighlightRenditionAspect,
  HighlightRenditionStatus,
  HighlightStage,
  HighlightStageStatus,
  Locale,
} from '@claw/shared-types';
import { z } from 'zod';

import { HIGHLIGHT_STT_MAX_WAV_BYTES } from '../../analysis/constants/highlight-analysis.constants';
import {
  HIGHLIGHT_MODEL_MAX_IMAGE_BYTES,
  HIGHLIGHT_MODEL_MAX_IMAGES,
  HIGHLIGHT_MODEL_MAX_USER_CHARS,
  HIGHLIGHT_PICKS_MAX,
} from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_MODEL_REQUEST_ID_MAX_CHARS } from '../../contracts/constants/highlight-model-call.constants';
import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';
import { HighlightChargeKind } from '../../../../generated/prisma';
import {
  HIGHLIGHT_GATEWAY_AMOUNT_PATTERN,
  HIGHLIGHT_GATEWAY_CHARGE_KEY_MAX_CHARS,
  HIGHLIGHT_GATEWAY_EVENT_TEXT_MAX_CHARS,
  HIGHLIGHT_GATEWAY_MAX_RENDITIONS_PER_EVENT,
  HIGHLIGHT_GATEWAY_OWNER_MAX_CHARS,
  HIGHLIGHT_GATEWAY_QUERY_MAX_CHARS,
  HIGHLIGHT_GATEWAY_SOURCE_MAX_HEIGHT,
  HIGHLIGHT_GATEWAY_SOURCE_MIN_HEIGHT,
} from '../constants/highlight-gateway.constants';
import { HighlightPlatformOperation } from '../enums/highlight-platform-operation.enum';

// Every gateway body, strict at every level: an unknown field (a user id, a surface, an amount, a
// provider, a URL) refuses the whole request. What is not here, the API reads from its own database
// or its own code.

const id = z.string().regex(HIGHLIGHT_PATH_ID_PATTERN);
const count = z.number().int().min(0).max(1_000_000);
const percent = z.number().int().min(0).max(100);
const requestId = z.string().min(1).max(HIGHLIGHT_MODEL_REQUEST_ID_MAX_CHARS);
const chargeKey = z.string().min(1).max(HIGHLIGHT_GATEWAY_CHARGE_KEY_MAX_CHARS);
const amount = z.string().regex(HIGHLIGHT_GATEWAY_AMOUNT_PATTERN);
const chargeKind = z.enum([HighlightChargeKind.ANALYSIS, HighlightChargeKind.RENDER]);
const userPrompt = z.string().min(1).max(HIGHLIGHT_MODEL_MAX_USER_CHARS);
const eventText = z.string().max(HIGHLIGHT_GATEWAY_EVENT_TEXT_MAX_CHARS).nullable();

/** Base64 only: a JSON string that is anything else is refused before it is decoded. */
const base64 = (maxBytes: number): z.ZodType<string> =>
  z.base64().max(Math.ceil(maxBytes / 3) * 4 + 4);

const images = z
  .array(z.strictObject({ base64: base64(HIGHLIGHT_MODEL_MAX_IMAGE_BYTES) }))
  .max(HIGHLIGHT_MODEL_MAX_IMAGES);

/** The lease the worker holds. The API checks it against the job row; it names no user. */
export const highlightGatewayLeaseSchema = z.strictObject({
  jobId: id,
  generation: z.number().int().min(1).max(2_147_483_647),
  owner: z.string().min(1).max(HIGHLIGHT_GATEWAY_OWNER_MAX_CHARS),
});

export const highlightGatewayPingSchema = z.strictObject({});

export const highlightGatewayChargeOpenSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  kind: chargeKind,
  idempotencyKey: chargeKey,
});

export const highlightGatewayChargeCommitSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  kind: chargeKind,
  idempotencyKey: chargeKey,
  /** What is due for the work done. The API clamps it to the price it computed itself. */
  dueMicroUsd: amount,
});

export const highlightGatewayChargeAbortSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  idempotencyKey: chargeKey,
});

export const highlightGatewayPlatformSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  operation: z.enum(HighlightPlatformOperation),
  requestId,
  userPrompt,
  images,
  maxOutputTokens: z.number().int().min(1).max(32_768),
});

export const highlightGatewayPickedSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  stage: z.enum([HighlightStage.JUDGE, HighlightStage.COPY]),
  requestId,
  position: z
    .number()
    .int()
    .min(0)
    .max(HIGHLIGHT_PICKS_MAX - 1),
  userPrompt,
  images,
  maxOutputTokens: z.number().int().min(1).max(32_768),
});

export const highlightGatewayResearchSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  query: z.string().min(1).max(HIGHLIGHT_GATEWAY_QUERY_MAX_CHARS),
  language: z.enum(Locale).nullable(),
});

export const highlightGatewaySpeechSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  seq: z.number().int().min(0).max(100_000),
  audioBase64: base64(HIGHLIGHT_STT_MAX_WAV_BYTES),
  /**
   * Present = a chosen clip heard again for its captions (the policy's `speechClip` chain), and `seq`
   * is the piece's number within that clip. Nothing else: no prompt, model, language or term.
   */
  clip: z.strictObject({ clipId: id }).optional(),
});

export const highlightGatewaySourceReadySchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
});

/** The worker names the tallest picture it can take; the API lowers it to the job's pinned policy. */
export const highlightGatewaySourceLinkSchema = z.strictObject({
  lease: highlightGatewayLeaseSchema,
  maxHeight: z
    .number()
    .int()
    .min(HIGHLIGHT_GATEWAY_SOURCE_MIN_HEIGHT)
    .max(HIGHLIGHT_GATEWAY_SOURCE_MAX_HEIGHT),
});

/** Only the frames the engine and its stages publish. Billing and publication frames are the API's. */
const eventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal(HighlightEventType.JOB_STATUS),
    data: z.strictObject({
      status: z.enum(HighlightJobStatus),
      progressPercent: percent,
      pauseReason: z.enum(HighlightPauseReason).nullable(),
      failureCode: z.enum(HighlightErrorCode).nullable(),
    }),
  }),
  z.strictObject({
    type: z.literal(HighlightEventType.STAGE_PROGRESS),
    data: z.strictObject({
      stage: z.enum(HighlightStage),
      status: z.enum(HighlightStageStatus),
      unitsDone: count,
      unitsTotal: count,
      progressPercent: percent,
      fraction: z.number().min(0).max(1).nullable(),
    }),
  }),
  z.strictObject({
    type: z.literal(HighlightEventType.ACTIVITY),
    data: z.strictObject({
      stage: z.enum(HighlightStage),
      kind: z.enum(HighlightActivityKind),
      text: eventText,
      host: eventText,
      url: eventText,
    }),
  }),
  z.strictObject({
    type: z.literal(HighlightEventType.CLIP_UPDATED),
    data: z.strictObject({
      clipId: id,
      rank: z.number().int().min(-1_000_000).max(1_000_000),
      status: z.enum(HighlightClipStatus),
      renditions: z
        .array(
          z.strictObject({
            aspect: z.enum(HighlightRenditionAspect),
            status: z.enum(HighlightRenditionStatus),
          }),
        )
        .max(HIGHLIGHT_GATEWAY_MAX_RENDITIONS_PER_EVENT),
    }),
  }),
]);

export const highlightGatewayEventPublishSchema = z.strictObject({
  jobId: id,
  /** The lease generation the worker holds; null for the engine's frames about a job it never held. */
  generation: z.number().int().min(1).max(2_147_483_647).nullable(),
  event: eventSchema,
});

export const highlightGatewayEventDiscardSchema = z.strictObject({ jobId: id });
