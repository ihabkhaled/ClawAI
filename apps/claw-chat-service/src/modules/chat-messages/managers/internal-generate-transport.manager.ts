import { Logger } from '@nestjs/common';
import { httpRequest, httpStream } from '../../../common/utilities';
import { AiStreamProtocol } from '../../../common/enums';
import { unreportedOutputTokens } from '@claw/shared-utilities';
import {
  INTERNAL_GENERATE_IDLE_TIMEOUT_MS,
  INTERNAL_GENERATE_MAX_TOTAL_MS,
} from '../constants/internal-generate.constants';
import { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import type { AccessControlService } from '../services/access-control.service';
import type {
  LlmResponse,
  OllamaChatRequest,
  OllamaChatResponse,
  OpenAiChatRequest,
  OpenAiChatResponse,
} from '../types/execution.types';
import type { FoldedProviderStream } from '../types/internal-generate-stream.types';
import type {
  InternalGenerateArgs,
  InternalGenerateReply,
  InternalGenerateStreamOptions,
  PreparedInternalGenerate,
} from '../types/internal-generate.types';
import { audioUsageOf } from '../utilities/audio-usage.utility';
import { withConnectorGatewayHeaders } from '../utilities/connector-gateway-headers.utility';
import { classifyGenerateFailure } from '../utilities/internal-generate-failure.utility';
import {
  buildInternalGenerateOllamaMessages,
  buildInternalGenerateOpenAiMessages,
  withEstimatedImageTokens,
} from '../utilities/internal-generate-images.utility';
import {
  assertAnswered,
  assertOllamaReplyAnswered,
  foldProviderStream,
  parseJsonObject,
  resolveFoldedAnswer,
} from '../utilities/internal-generate-stream.utility';
import { internalGenerateMaxTokensWithRoom } from '../utilities/internal-generate-thinking.utility';
import { modelRequiresMaxCompletionTokens } from '../utilities/openai-request-shape.utility';
import {
  redactProviderText,
  toProviderHttpFailure,
} from '../utilities/provider-http-failure.utility';
import { providerFailureCode } from '../utilities/runtime-v2-provider-failure.utility';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import type { InternalGenerateSettlementManager } from './internal-generate-settlement.manager';
import type { ProviderReplyManager } from './provider-reply.manager';

/**
 * The provider hop of an internal generate call, buffered or streamed. Every
 * failure exit gives the caller's hold back (a cancel after streamed text is
 * settled instead).
 */
export class InternalGenerateTransportManager {
  private readonly logger = new Logger(InternalGenerateTransportManager.name);

  constructor(
    private readonly accessControlService: AccessControlService,
    private readonly replies: ProviderReplyManager,
    private readonly settlement: InternalGenerateSettlementManager,
  ) {}

  /**
   * The request body. Native Ollama shape (`options.num_predict` instead of
   * OpenAI's top-level `max_tokens`, and a `think` switch) for the OLLAMA
   * connector; OpenAI-compatible for everything else.
   *
   * `think` is OFF unless the caller asked: Ollama's output budget covers the
   * thinking AND the answer, so a model left to think can spend all of it
   * reasoning and return empty content (kimi, 2026-10-13). The chat path made
   * the same choice for the same reason (`resolveOllamaThink`).
   */
  buildInternalGenerateBody(
    prepared: PreparedInternalGenerate,
    thinking: boolean | undefined,
    stream: boolean,
  ): OpenAiChatRequest | OllamaChatRequest {
    const { model, cappedMaxTokens } = prepared;
    if (prepared.isOllamaConnector) {
      return {
        model,
        messages: buildInternalGenerateOllamaMessages(prepared),
        stream,
        options: { num_predict: cappedMaxTokens },
        think: thinking ?? false,
      };
    }
    return {
      model,
      messages: buildInternalGenerateOpenAiMessages(prepared),
      stream,
      // Asks for the closing usage frame, so a streamed call settles on
      // measured tokens rather than an estimate.
      ...(stream ? { stream_options: { include_usage: true } } : {}),
      ...(prepared.reasoningEffort === undefined
        ? {}
        : { reasoning_effort: prepared.reasoningEffort }),
      ...this.outputCapField(model, internalGenerateMaxTokensWithRoom(prepared)),
    };
  }

  // The cap as a spreadable field, for bodies built as one literal.
  private outputCapField(
    model: string,
    cap: number,
  ): { max_tokens: number } | { max_completion_tokens: number } {
    return modelRequiresMaxCompletionTokens(model)
      ? { max_completion_tokens: cap }
      : { max_tokens: cap };
  }

  /**
   * The provider hop for `generateOnce`, so the hold is released on any throw.
   *
   * Split out because the reserve/release pairing has to wrap the request and
   * the non-2xx branch together: raising the provider error without giving the
   * hold back would leave the user's money parked until the sweeper reclaimed
   * it fifteen minutes later.
   *
   * With a `clientSignal` (the stream endpoint's buffered fallback) a failure
   * is also classified: a ceiling hit or a cancelled caller gets its own code
   * and release reason. Without one the error and the reason are untouched.
   */
  async postGenerateOnce(args: {
    prepared: PreparedInternalGenerate;
    body: OpenAiChatRequest | OllamaChatRequest;
    startTime: number;
    timeoutMs: number;
    clientSignal?: AbortSignal;
  }): Promise<InternalGenerateReply> {
    const { prepared } = args;
    try {
      const response = await httpRequest<OpenAiChatResponse | OllamaChatResponse>({
        url: prepared.url,
        allowedHosts: prepared.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${prepared.apiKey}` },
          prepared.gatewayHeaders,
        ),
        body: args.body,
        timeoutMs: args.timeoutMs,
        ...(args.clientSignal === undefined ? {} : { signal: args.clientSignal }),
      });
      if (!response.ok) {
        this.logger.error(
          `generateOnce: ${prepared.provider} returned status=${String(response.status)} body=${redactProviderText(response.data)}`,
        );
        throw toProviderHttpFailure({
          status: response.status,
          body: response.data,
          failureCode: providerFailureCode(response.status),
          fallbackMessage: `Provider ${prepared.provider} returned ${String(response.status)}`,
        });
      }
      const reply = withEstimatedImageTokens(
        this.parseInternalGenerateReply(response.data, prepared, args.startTime),
        prepared.imagePromptTokens,
      );
      const hidden = unreportedOutputTokens(response.data);
      return hidden === 0 ? reply : { ...reply, unreportedOutputTokens: hidden };
    } catch (error: unknown) {
      if (args.clientSignal === undefined) {
        await this.accessControlService.releaseCredit(prepared.hold, 'PROVIDER_ERROR');
        throw error;
      }
      const failure = classifyGenerateFailure(error, args.clientSignal);
      await this.accessControlService.releaseCredit(prepared.hold, failure.releaseReason);
      throw failure.error;
    }
  }

  private parseInternalGenerateReply(
    data: OpenAiChatResponse | OllamaChatResponse,
    prepared: PreparedInternalGenerate,
    startTime: number,
  ): LlmResponse {
    const { provider, model, promptTextForEstimate } = prepared;
    if (prepared.isOllamaConnector) {
      const reply = data as OllamaChatResponse;
      // Told apart from an empty envelope before the shared parser (which
      // serves every chat surface) throws one code for both.
      assertOllamaReplyAnswered(reply, provider, model);
      return this.replies.parseOllamaChatResponse(
        reply,
        provider,
        model,
        startTime,
        false,
        promptTextForEstimate,
      );
    }
    return this.replies.parseCloudResponse(
      data as OpenAiChatResponse,
      provider,
      model,
      startTime,
      false,
      promptTextForEstimate,
    );
  }

  /**
   * The streaming provider hop of `generateOnceStream`.
   *
   * Aborts on its own clocks (idle, ceiling) and on the caller's signal, and
   * every exit gives the hold back under the reason that is true. The count of
   * characters already streamed is logged on a failure: the provider billed us
   * for those tokens and the hold is released regardless (the existing policy
   * for a failed call), so the loss has to be measurable.
   */
  async streamGenerateOnce(args: {
    prepared: PreparedInternalGenerate;
    request: InternalGenerateArgs;
    startTime: number;
    options: InternalGenerateStreamOptions;
  }): Promise<LlmResponse> {
    const { prepared, options } = args;
    let streamedChars = 0;
    try {
      const result = await httpStream({
        url: prepared.url,
        allowedHosts: prepared.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${prepared.apiKey}` },
          prepared.gatewayHeaders,
        ),
        body: this.buildInternalGenerateBody(prepared, args.request.thinking, true),
        timeoutMs: INTERNAL_GENERATE_IDLE_TIMEOUT_MS,
        maxTotalMs: INTERNAL_GENERATE_MAX_TOTAL_MS,
        signal: options.signal,
      });
      if (!result.ok) {
        this.logger.error(
          `generateOnceStream: ${prepared.provider} returned status=${String(result.status)} body=${redactProviderText(result.errorBody)}`,
        );
        throw toProviderHttpFailure({
          status: result.status,
          body: result.errorBody,
          failureCode: providerFailureCode(result.status),
          fallbackMessage: `Provider ${prepared.provider} returned ${String(result.status)}`,
        });
      }
      const folded = await foldProviderStream(
        result.chunks,
        prepared.isOllamaConnector ? AiStreamProtocol.OLLAMA_NDJSON : AiStreamProtocol.OPENAI_SSE,
        (chunkChars) => {
          streamedChars += chunkChars;
          options.onActivity(chunkChars);
        },
      );
      return this.buildStreamedReply(folded, prepared, args.startTime);
    } catch (error: unknown) {
      const failure = classifyGenerateFailure(error, options.signal);
      // A caller who cancels after text was streamed still pays for it: the
      // provider generated those tokens. Settled on the character estimate,
      // capped at the hold; everything else goes back whole.
      // A caller who settles for itself is never charged by chat on its own (ADR-250).
      const settleCancelled =
        failure.releaseReason === 'CANCELLED' &&
        streamedChars > 0 &&
        args.request.settlement !== InternalGenerateSettlement.CALLER;
      this.logger.warn(
        `generateOnceStream: ${prepared.provider}/${prepared.model} failed after ${String(Date.now() - args.startTime)}ms, streamedChars=${String(streamedChars)}, hold ${settleCancelled ? 'settled on the streamed-character estimate' : `released as ${failure.releaseReason}`}`,
      );
      if (settleCancelled) {
        await this.settlement.settleCancelledGenerate(args.request, prepared, streamedChars);
      } else {
        await this.accessControlService.releaseCredit(prepared.hold, failure.releaseReason);
      }
      throw failure.error;
    }
  }

  /** The folded stream as the response the settlement and the caller read. */
  private buildStreamedReply(
    folded: FoldedProviderStream,
    prepared: PreparedInternalGenerate,
    startTime: number,
  ): LlmResponse {
    const buffered = this.readBufferedReplyFromStream(folded, prepared, startTime);
    if (buffered !== undefined) {
      return buffered;
    }
    const { content, reasoning } = resolveFoldedAnswer(folded);
    if (content.trim().length === 0) {
      // Bounded shape only, never the text itself. Whether the model spent its
      // budget thinking is what tells an operator to raise the budget or to
      // switch thinking off.
      this.logger.warn(
        `generateOnceStream: ${prepared.provider}/${prepared.model} returned no content (thinkingChars=${String(reasoning.length)} finishReason=${folded.finishReason ?? 'none'} completionTokens=${String(folded.completionTokens ?? 0)})`,
      );
    }
    assertAnswered(content, reasoning, prepared.provider, prepared.model);
    return {
      content,
      provider: prepared.provider,
      model: prepared.model,
      // The provider's own count, else an estimate: a settlement on zero would
      // bill a measured call at nothing.
      inputTokens:
        folded.promptTokens ??
        estimateTokensFromText(prepared.promptTextForEstimate) + prepared.imagePromptTokens,
      outputTokens: folded.completionTokens ?? estimateTokensFromText(`${content}${reasoning}`),
      // Absent stays absent: "the provider told us nothing" is not a zero.
      ...(folded.cachedPromptTokens === undefined
        ? {}
        : { cachedPromptTokens: folded.cachedPromptTokens }),
      ...(folded.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheCreationPromptTokens: folded.cacheCreationPromptTokens }),
      ...(folded.reasoningTokens === undefined ? {} : { reasoningTokens: folded.reasoningTokens }),
      ...(folded.unreportedOutputTokens === undefined
        ? {}
        : { unreportedOutputTokens: folded.unreportedOutputTokens }),
      ...audioUsageOf(folded),
      latencyMs: Date.now() - startTime,
      finishReason: folded.finishReason,
      usedFallback: false,
      ...(reasoning.length > 0 ? { reasoning } : {}),
    };
  }

  /**
   * A provider that answered `stream: true` with one plain JSON document (it
   * cannot stream and its connector did not say so). The SSE reader finds
   * nothing in it, so the raw body is read as the buffered reply it is. No
   * activity was sent for it, which is true: no bytes arrived until the end.
   */
  private readBufferedReplyFromStream(
    folded: FoldedProviderStream,
    prepared: PreparedInternalGenerate,
    startTime: number,
  ): LlmResponse | undefined {
    if (folded.sawFragment || prepared.isOllamaConnector) {
      return undefined;
    }
    const record = parseJsonObject(folded.rawBody);
    if (record === undefined || !Array.isArray(record['choices'])) {
      return undefined;
    }
    const response = this.replies.parseCloudResponse(
      record as OpenAiChatResponse,
      prepared.provider,
      prepared.model,
      startTime,
      false,
      prepared.promptTextForEstimate,
    );
    assertAnswered(response.content, '', prepared.provider, prepared.model);
    return response;
  }
}
