import { HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';
import { z } from 'zod';

import {
  transcribeFailedAttemptsSchema,
  transcribeReplySchema,
} from '../../../processing/schemas/processing.schemas';
import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightSplitOpenKind } from '../../contracts/enums/highlight-split-open-kind.enum';
import { HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS } from '../../source-fetch/constants/highlight-source-fetch-vendor.constants';
import {
  HIGHLIGHT_GATEWAY_AMOUNT_PATTERN,
  HIGHLIGHT_GATEWAY_MAX_NOTES,
} from '../constants/highlight-gateway.constants';
import { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';

// What the worker accepts from the gateway. A reply that does not match is treated as no answer
// (rule 28 item 7): fail closed.

const amount = z.string().regex(HIGHLIGHT_GATEWAY_AMOUNT_PATTERN);
const pauseReason = z.enum(HighlightPauseReason);
const tokens = z.number().int().min(0).nullable();

export const highlightGatewayErrorSchema = z.object({
  gatewayCode: z.enum(HighlightGatewayRefusal).optional(),
  errorCode: z.enum(HighlightErrorCode).optional(),
});

export const highlightGatewayPingReplySchema = z.object({ ok: z.literal(true) });

export const highlightGatewayAckSchema = z.object({ ok: z.literal(true) });

export const highlightGatewayOpenReplySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal(HighlightSplitOpenKind.OPEN) }),
  z.object({ kind: z.literal(HighlightSplitOpenKind.CHARGED) }),
  z.object({ kind: z.literal(HighlightSplitOpenKind.PAUSED), reason: pauseReason }),
]);

export const highlightGatewayCommitReplySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal(HighlightChargeOutcomeKind.COMPLETED), chargedMicroUsd: amount }),
  z.object({ kind: z.literal(HighlightChargeOutcomeKind.PAUSED), reason: pauseReason }),
]);

export const highlightGatewayModelReplySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal(HighlightModelResultKind.OK),
    value: z.unknown(),
    provider: z.string().max(200),
    model: z.string().max(300),
    inputTokens: tokens,
    outputTokens: tokens,
    costMicroUsd: amount.nullable(),
    chargedMicroUsd: amount,
    replayed: z.boolean(),
  }),
  z.object({ kind: z.literal(HighlightModelResultKind.PAUSED), reason: pauseReason }),
  z.object({
    kind: z.enum([
      HighlightModelResultKind.TRANSIENT,
      HighlightModelResultKind.INVALID_REPLY,
      HighlightModelResultKind.REFUSED,
    ]),
    errorCode: z.enum(HighlightErrorCode),
    isProviderRefused: z.boolean().optional(),
  }),
]);

export const highlightGatewayResearchReplySchema = z.object({
  notes: z
    .array(
      z.object({
        query: z.string().max(400),
        title: z.string().max(2_000),
        snippet: z.string().max(4_000),
        host: z.string().max(300),
        url: z.string().max(2_048).nullable(),
      }),
    )
    .max(HIGHLIGHT_GATEWAY_MAX_NOTES),
});

export const highlightGatewaySourceReadyReplySchema = z.object({ ready: z.boolean() });

/** A temporary vendor link: bounded text only. The worker still judges its host before it asks for a byte. */
export const highlightGatewaySourceLinkReplySchema = z.object({
  link: z
    .object({
      url: z.string().min(1).max(HIGHLIGHT_SOURCE_FETCH_LINK_MAX_CHARS),
      extension: z.string().min(1).max(8),
      // The qualities the paid service sells (HighlightSourceFetchQuality).
      height: z.literal([360, 480, 720, 1080]),
    })
    .nullable(),
});

export const highlightGatewaySpeechReplySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal(HighlightTranscriptionOutcomeKind.OK),
    reply: transcribeReplySchema,
  }),
  z.object({
    kind: z.literal(HighlightTranscriptionOutcomeKind.TRANSIENT),
    failedAttempts: transcribeFailedAttemptsSchema,
  }),
  z.object({
    kind: z.literal(HighlightTranscriptionOutcomeKind.REJECTED),
    failedAttempts: transcribeFailedAttemptsSchema,
  }),
  z.object({
    kind: z.literal(HighlightTranscriptionOutcomeKind.BLOCKED),
    failedAttempts: transcribeFailedAttemptsSchema,
  }),
  z.object({
    kind: z.literal(HighlightTranscriptionOutcomeKind.PROVIDER_REFUSED),
    failedAttempts: transcribeFailedAttemptsSchema,
  }),
]);
