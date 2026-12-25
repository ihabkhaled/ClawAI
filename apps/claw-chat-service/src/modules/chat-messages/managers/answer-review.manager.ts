import { type Logger } from '@nestjs/common';
import type { LlmResponse, MessageRoutedData, ThreadSettings } from '../types/execution.types';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import type { AssembledContext } from '../types/context.types';
import { type QualityCheckManager } from './quality-check.manager';
import { type JudgeRefereeManager } from './judge-referee.manager';
import { type ChatStreamService } from '../services/chat-stream.service';
import type { ExecutionOptions } from '../types/execution-options.types';
import { mediaGenerationsField } from '../utilities/media-metadata.utility';
import { isPickedModelTurn } from '../utilities/picked-model-fallback.utility';
import {
  addReRouteMetadata,
  hasMadeMedia,
  isGenerationResponse,
} from '../utilities/candidate-attempt.utility';
import {
  buildExecutionMetadata,
  resolveMaxOutputTokens,
  shouldEscalateFastPathResponse,
} from '../utilities/execution-options.utility';
import type {
  ChatProviderCaller,
  JudgeRefereeRunner,
} from '../types/chat-execution-collaborators.types';

/**
 * What happens to an answer before it is accepted: the fast-path escalation, the
 * quality re-route and the judge/referee review.
 */
export class AnswerReviewManager {
  constructor(
    private readonly logger: Logger,
    private readonly chatStreamService: ChatStreamService,
    private readonly qualityCheckManager: QualityCheckManager,
    private readonly judgeRefereeManager: JudgeRefereeManager,
    private readonly callProvider: ChatProviderCaller,
    private readonly runJudgeRefereePipeline: JudgeRefereeRunner,
  ) {}

  async maybeEscalateFastPath(
    response: LlmResponse,
    candidate: { provider: string; model: string },
    context: AssembledContext,
    payload: MessageRoutedData,
    executionOptions: ExecutionOptions,
    threadSettings: ThreadSettings | undefined,
    startTime: number,
    candidateIndex: number,
  ): Promise<{ response: LlmResponse; escalated: boolean }> {
    if (
      !executionOptions.fastPathEnabled ||
      isGenerationResponse(response) ||
      hasMadeMedia(response) ||
      !(
        shouldEscalateFastPathResponse(response.content) ||
        // A reasoning model spends the 512-token fast-path cap thinking and
        // stops mid-sentence ("finish_reason=length" after 65 characters,
        // production 2026-09-19). A cut-off answer is the weakest answer.
        classifyModelTurn(response).cutOff
      )
    ) {
      return { response, escalated: false };
    }
    this.logger.debug(
      `execute: escalating fast path to full path for message ${payload.messageId}`,
    );
    const escalatedExecutionOptions: ExecutionOptions = {
      fastPathEnabled: false,
      maxOutputTokens: resolveMaxOutputTokens(
        payload.routingMode,
        threadSettings,
        false,
        payload.selectedModel,
      ),
      applyShortResponseConstraint: false,
    };
    const escalated = await this.callProvider(
      candidate.provider,
      candidate.model,
      context,
      startTime,
      candidateIndex > 0,
      threadSettings,
      payload.routingMode,
      escalatedExecutionOptions,
    );
    // Stopped while escalating: the answer the user already has stays, marked as stopped.
    return escalated.finishReason === 'cancelled'
      ? { response: { ...response, finishReason: 'cancelled' }, escalated: false }
      : { response: escalated, escalated: true };
  }

  evaluateQuality(args: {
    response: LlmResponse;
    finalProviderResponse: LlmResponse;
    candidate: { provider: string; model: string };
    candidates: Array<{ provider: string; model: string }>;
    candidateIndex: number;
    payload: MessageRoutedData;
    context: AssembledContext;
    executionOptions: ExecutionOptions;
    threadSettings: ThreadSettings | undefined;
    userPrompt: string;
    reRouteAttempt: number;
    reRouteReasons: string[];
  }): { kind: 'reRoute'; reasons: string[] } | { kind: 'pass'; response: LlmResponse } {
    if (args.executionOptions.fastPathEnabled) {
      return { kind: 'pass', response: args.finalProviderResponse };
    }
    const recentAssistantContents = args.context.threadMessages
      .filter((message) => message.role === 'ASSISTANT')
      .slice(-3)
      .map((message) => message.content);
    const qualityResult = this.qualityCheckManager.checkResponseQuality(
      args.response.content,
      args.userPrompt,
      args.threadSettings,
      recentAssistantContents,
    );
    const reRouteDecision = this.qualityCheckManager.shouldReRoute(
      qualityResult,
      args.reRouteAttempt,
      args.threadSettings,
    );

    // A picked model is never swapped for a weak-but-successful answer: its
    // substitutes stand in for provider FAILURES only.
    if (
      reRouteDecision.shouldReRoute &&
      !isPickedModelTurn(args.payload) &&
      args.candidateIndex < args.candidates.length - 1
    ) {
      const nextCandidate = args.candidates.at(args.candidateIndex + 1);
      this.logger.warn(
        `Weak response detected from ${args.candidate.provider}/${args.candidate.model} (score: ${String(qualityResult.score.toFixed(2))}). Reasons: ${qualityResult.reasons.join(', ')}. Escalating to ${nextCandidate?.provider ?? 'next'}/${nextCandidate?.model ?? 'next'}.`,
      );
      this.chatStreamService.emitFallbackAttempt(args.payload.threadId, {
        failedProvider: args.candidate.provider,
        failedModel: args.candidate.model,
        error: `Weak response (score: ${String(qualityResult.score.toFixed(2))}): ${qualityResult.reasons.join(', ')}`,
        attempt: args.reRouteAttempt + 1,
        totalCandidates: args.candidates.length,
        nextProvider: nextCandidate?.provider,
        nextModel: nextCandidate?.model,
      });
      return { kind: 'reRoute', reasons: qualityResult.reasons };
    }

    return args.reRouteAttempt > 0
      ? {
          kind: 'pass',
          response: addReRouteMetadata(
            args.response,
            args.payload,
            qualityResult.score,
            args.reRouteAttempt,
            args.reRouteReasons,
          ),
        }
      : { kind: 'pass', response: args.finalProviderResponse };
  }

  async finalizeWithJudge(
    finalResponse: LlmResponse,
    context: AssembledContext,
    payload: MessageRoutedData,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions,
    fastPathEscalated: boolean,
  ): Promise<{ kind: 'success'; response: LlmResponse }> {
    const judgeResult = await this.runJudgeRefereePipeline(
      finalResponse,
      context,
      payload,
      threadSettings,
      executionOptions.fastPathEnabled,
    );
    if (judgeResult) {
      const judgedResponse =
        judgeResult.escalatedResponse ?? judgeResult.revisedResponse ?? finalResponse;
      return {
        kind: 'success',
        response: {
          ...judgedResponse,
          // The judge grades or rewrites the TEXT; the media the answer made stays on the message.
          ...mediaGenerationsField(finalResponse),
          judgeRefereeMetadata: this.judgeRefereeManager.buildMetadata(judgeResult),
          ...buildExecutionMetadata(executionOptions, fastPathEscalated),
        },
      };
    }
    return {
      kind: 'success',
      response: {
        ...finalResponse,
        ...buildExecutionMetadata(executionOptions, fastPathEscalated),
      },
    };
  }
}
