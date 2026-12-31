import { TokenLedgerContext } from '@claw/shared-types';
import { PLAN_FEATURE_REFUSAL_METADATA_TYPE } from '../constants/plan-feature-refusal.constants';
import { MODEL_TURN_CANCELLED_FINISH_REASON } from '../constants/model-turn.constants';
import { MAX_STORED_REASONING_CHARS } from '../constants/stored-reasoning.constants';
import type { LlmResponse } from '../types/execution.types';
import { responseAttachmentMemory } from './attachment-memory.utility';
import { classifyModelTurn } from './model-turn.utility';
import { imageMaskRefusalMetaPart } from './image-mask-refusal.utility';
import { reasoningDurationOf } from './reasoning-duration.utility';

// The parts of an assistant message's metadata that come from the model response alone.

/**
 * Persists the chain of thought the model streamed.
 *
 * Reasoning was produced by the stream executor, shown live, and then thrown
 * away — so refreshing the page lost it, and reopening a thread the next day
 * showed an answer with no trace of how it was reached.
 *
 * Capped, because a reasoning model can emit more thinking than answer and
 * this rides in a JSONB column read on every message page. Truncation is
 * visible rather than silent, matching how the snapshot sanitizer handles an
 * over-long message.
 */
export function buildReasoningMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  const reasoning = llmResponse.reasoning?.trim();
  return reasoning === undefined || reasoning.length === 0
    ? {}
    : {
        reasoning:
          reasoning.length <= MAX_STORED_REASONING_CHARS
            ? reasoning
            : `${reasoning.slice(0, MAX_STORED_REASONING_CHARS)}

…`,
        ...reasoningDurationOf(llmResponse),
      };
}

// What each attachment actually was for the lane that answered — the same
// `metadata.fileDelivery` shape compare writes (ADR-120). Single chat used to
// record nothing, so "did the model see my image?" had no answer after the
// fact. Absent on turns with no attachments.
// `helperExecutions` names the helper models that worked for the lane (the
// vision helper, ADR-120 batch 5). The message's provider/model stay the
// conversational model's; they are never overwritten by a helper.
export function buildFileDeliveryMetaPart(
  llmResponse: Pick<
    LlmResponse,
    'fileDelivery' | 'helperExecutions' | 'videoObservations' | 'imageObservations'
  >,
): Record<string, unknown> {
  const helperExecutions = llmResponse.helperExecutions ?? [];
  const attached = (llmResponse.fileDelivery ?? []).filter((entry) => entry.carried !== true);
  return {
    ...(attached.length === 0 ? {} : { fileDelivery: attached }),
    ...(helperExecutions.length > 0 ? { helperExecutions } : {}),
    // What the helpers saw in images and video frames, so a follow-up still knows (rules/42 item 26).
    ...responseAttachmentMemory(llmResponse),
  };
}

// Records that the answer was shortened to fit the user's remaining
// pay-as-you-go credit, so the notice survives a page refresh. The live SSE
// frame is gone by then, and a short answer with no explanation reads as the
// model being bad rather than the wallet being empty. Absent on every
// unclamped reply so existing metadata is untouched.
export function buildPaygMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return llmResponse.paygClamped === true ? { paygClamped: true } : {};
}

// Persists the Ollama Cloud agentic tool-call transcript so the FE can
// render an expandable "Used X web tools" badge under the assistant
// message after a page refresh. Empty when the model did not call any
// tools (the common path for non-agentic models).
export function buildToolTranscriptMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return llmResponse.toolTranscript === undefined
    ? {}
    : { toolTranscript: llmResponse.toolTranscript };
}

// Bug-hunt 2026-05-31, Fix 2 — surface mid-sentence truncation in the
// assistant message metadata so the FE can render a "context exhausted
// — raise ctx_size or shorten prompt" banner instead of silently
// showing the cut-off reply. The flag is additive; existing consumers
// that don't know about it ignore unknown metadata keys.
export function buildTruncationMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return classifyModelTurn(llmResponse).cutOff ? { truncatedAtContextLimit: true } : {};
}

// A Stop (or a run cut short by a deadline) keeps the words produced; without this
// the half answer reads as a finished one after a refresh.
export function buildStoppedMetaPart(
  llmResponse: Pick<LlmResponse, 'finishReason'>,
): Record<string, unknown> {
  return llmResponse.finishReason === MODEL_TURN_CANCELLED_FINISH_REASON
    ? { answerStopped: true }
    : {};
}

// Feature 2 — persists token usage transparency on the assistant message so
// the FE can show whether counts were native or estimated and which context
// produced them, surviving a page refresh.
export function buildTokenUsageMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return llmResponse.imageGenerationId ||
    llmResponse.videoGenerationId ||
    llmResponse.fileGenerationId
    ? {}
    : {
        tokenContext: llmResponse.tokenContext ?? TokenLedgerContext.CHAT,
        ...(llmResponse.tokenEstimated === undefined
          ? {}
          : { tokenEstimated: llmResponse.tokenEstimated }),
        ...(llmResponse.tokenSource === undefined ? {} : { tokenSource: llmResponse.tokenSource }),
      };
}

export function buildGenerationMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return { ...llmResponse.fileTurnMetadata, ...generationOutcome(llmResponse) };
}

function generationOutcome(llmResponse: LlmResponse): Record<string, unknown> {
  if (llmResponse.imageGenerationId) {
    return { type: 'image_generation', generationId: llmResponse.imageGenerationId };
  }
  if (llmResponse.videoGenerationId) {
    return { type: 'video_generation', generationId: llmResponse.videoGenerationId };
  }
  if (llmResponse.fileGenerationId) {
    return { type: 'file_generation', generationId: llmResponse.fileGenerationId };
  }
  // The plan's AI-file allowance was used: the chat shows a translated
  // notice from these numbers (ADR-110).
  if (llmResponse.planFeatureRefusal) {
    // The plan lacks the media feature the turn needed (ADR-122); the chat
    // renders a translated upgrade notice keyed on `planFeature`.
    return {
      type: PLAN_FEATURE_REFUSAL_METADATA_TYPE,
      planFeature: llmResponse.planFeatureRefusal.feature,
    };
  }
  if (llmResponse.imageMaskRefusal) {
    // image-service refused the picture request (mask, too many pictures, pictures off);
    // the chat renders a translated notice, with the maximum when the refusal has one.
    return imageMaskRefusalMetaPart(llmResponse.imageMaskRefusal);
  }
  return llmResponse.fileLimit ? { type: 'file_limit', fileLimit: llmResponse.fileLimit } : {};
}

export function buildReRouteMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return !llmResponse.reRouted
    ? {}
    : {
        reRouted: true,
        originalProvider: llmResponse.originalProvider,
        originalModel: llmResponse.originalModel,
        originalScore: llmResponse.originalScore,
        reRouteAttempts: llmResponse.reRouteAttempts,
        reRouteReasons: llmResponse.reRouteReasons,
      };
}

export function buildFastPathMetaPart(llmResponse: LlmResponse): Record<string, unknown> {
  return {
    ...(llmResponse.fastPathUsed ? { fastPathUsed: true } : {}),
    ...(llmResponse.fastPathEscalated ? { fastPathEscalated: true } : {}),
    ...(llmResponse.executionPath ? { executionPath: llmResponse.executionPath } : {}),
    ...(llmResponse.targetLatencyMs ? { targetLatencyMs: llmResponse.targetLatencyMs } : {}),
  };
}
