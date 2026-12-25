import { TokenLedgerContext } from '@claw/shared-types';
import type { ChatMessage, RoutingMode } from '../../../generated/prisma';
import type { LlmResponse, MessageRoutedData } from '../types/execution.types';
import type { MessageCompletedEventInput } from '../types/message-completed-event.types';
import type { MessageCompletedOutcomeOverrides } from '../types/message-completed-outcome.types';
import { buildFastPathMetaPart } from './answer-outcome-metadata.utility';
import { answersPasswordQuestion } from './archive-history.utility';
import { redactArchivePasswords } from './archive-password.utility';
import { currentClientKind } from './client-surface.utility';
import { hasContextSave } from './context-save-note.utility';
import {
  readMetadata,
  readMetaNumber,
  readMetaString,
  readNestedObject,
} from './metadata-read.utility';

// The payloads of the events chat publishes about a stored answer.

/** `message.completed`, for the audit ledger and memory. */
export function buildMessageCompletedEvent(
  args: MessageCompletedEventInput,
): Record<string, unknown> {
  const { payload, assistantMessage, llmResponse, thread, messages, outcomeOverrides } = args;
  const { outsideText } = args;
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'USER');
  return {
    messageId: payload.messageId,
    threadId: payload.threadId,
    assistantMessageId: assistantMessage.id,
    userId: thread?.userId,
    // SEC-006: a chat with memory off is not a memory SOURCE either.
    useMemory: thread?.useMemory ?? true,
    provider: llmResponse.provider,
    model: llmResponse.model,
    inputTokens: llmResponse.inputTokens,
    outputTokens: llmResponse.outputTokens,
    latencyMs: llmResponse.latencyMs,
    usedFallback: llmResponse.usedFallback,
    routingMode: payload.routingMode as RoutingMode,
    detectedCategory: payload.detectedCategory,
    ...buildPublishContentPart(payload, assistantMessage, lastUserMsg),
    // memory-service stores it as the origin of a memory it learns from this turn.
    ...(outsideText === undefined ? {} : { outsideText }),
    timestamp: new Date().toISOString(),
    ...buildPublishOutcomePart(outcomeOverrides, llmResponse),
    ...buildPublishTokenPart(llmResponse),
    ...(outcomeOverrides?.errorMessage ? { errorMessage: outcomeOverrides.errorMessage } : {}),
    ...(payload.routerModel ? { routerModel: payload.routerModel } : {}),
    ...buildFastPathMetaPart(llmResponse),
    ...buildPublishReRoutePart(llmResponse),
    ...buildPublishJudgePart(llmResponse),
  };
}

export function buildFeedbackEvent(
  updated: ChatMessage,
  feedback: string | null,
): Record<string, unknown> {
  const metadata = readMetadata(updated.metadata);
  const routeRoadmap = readNestedObject(metadata, 'routeRoadmap');
  return {
    messageId: updated.id,
    threadId: updated.threadId,
    feedback,
    routingMessageId: readMetaString(metadata, 'sourceMessageId'),
    provider: updated.provider ?? undefined,
    model: updated.model ?? undefined,
    routingMode: updated.routingMode ?? undefined,
    routerModel: updated.routerModel ?? null,
    judgeDecision: readMetaString(metadata, 'judgeDecision'),
    judgeConfidence: readMetaNumber(metadata, 'judgeConfidence'),
    detectedCategory: readMetaString(routeRoadmap, 'selectedExecutionPath'),
    timestamp: new Date().toISOString(),
  };
}

// A reply the user stopped is not a completed one. Reporting it as completed
// taught routing-service's router education that the model had answered well.
function buildPublishOutcomePart(
  outcomeOverrides: MessageCompletedOutcomeOverrides | undefined,
  llmResponse: LlmResponse,
): Record<string, unknown> {
  const stopped = llmResponse.finishReason === 'cancelled';
  return {
    executionSuccess: outcomeOverrides?.executionSuccess ?? true,
    finalStatus: outcomeOverrides?.finalStatus ?? (stopped ? 'cancelled' : 'completed'),
  };
}

// Feature 2 — usage attribution: tag the completed message with the call
// context and whether the token counts were estimated / native / mixed.
function buildPublishTokenPart(llmResponse: LlmResponse): Record<string, unknown> {
  const clientSurface = currentClientKind();
  return {
    ...(clientSurface === undefined ? {} : { clientSurface }),
    tokenContext: llmResponse.tokenContext ?? TokenLedgerContext.CHAT,
    ...(llmResponse.tokenEstimated === undefined
      ? {}
      : { tokenEstimated: llmResponse.tokenEstimated }),
    ...(llmResponse.tokenSource === undefined ? {} : { tokenSource: llmResponse.tokenSource }),
  };
}

/**
 * The turn's text, or none of it under zero retention (F055): memory-service
 * extracts — and keeps — memories from these two fields, and skips a
 * completion without them. Every usage field is published either way.
 */
function buildPublishContentPart(
  payload: MessageRoutedData,
  assistantMessage: ChatMessage,
  lastUserMessage: ChatMessage | undefined,
): Record<string, unknown> {
  return payload.zeroRetention === true
    ? { zeroRetention: true }
    : {
        content: assistantMessage.content,
        // A save turn (ADR-134) was saved on purpose; letting extraction re-mine
        // the same words would file a duplicate suggestion of what was just saved.
        // Memory extraction never reads an archive password (ADR-312).
        userContent:
          hasContextSave(assistantMessage) || lastUserMessage === undefined
            ? undefined
            : redactArchivePasswords(
                lastUserMessage.content,
                answersPasswordQuestion(lastUserMessage.metadata),
              ),
      };
}

function buildPublishReRoutePart(llmResponse: LlmResponse): Record<string, unknown> {
  return !llmResponse.reRouted
    ? {}
    : {
        reRouted: true,
        originalProvider: llmResponse.originalProvider,
        originalModel: llmResponse.originalModel,
        reRouteAttempts: llmResponse.reRouteAttempts,
      };
}

function buildPublishJudgePart(llmResponse: LlmResponse): Record<string, unknown> {
  const judge = llmResponse.judgeRefereeMetadata;
  return judge === undefined
    ? {}
    : {
        judgeDecision: judge.judgeDecision,
        criticModel: judge.criticModel,
        judgeModel: judge.judgeModel,
        criticScore: judge.criticScore,
        judgeConfidence: judge.judgeConfidence,
      };
}
