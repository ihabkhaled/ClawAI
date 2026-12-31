import { type Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import { withCallerAbort } from '../../../common/utilities/abort-signal.utility';
import { BusinessException } from '../../../common/errors';
import {
  ANTHROPIC_PROVIDER,
  LLAMACPP_CONNECTOR_PROVIDER,
  LLAMACPP_PROVIDER,
  OLLAMA_CONNECTOR_PROVIDER,
  OLLAMA_PROVIDER,
} from '../../../common/constants';
import type { LlmResponse, ThreadSettings } from '../types/execution.types';
import type { UnbilledThinkingSpend } from '../types/unbilled-thinking.types';
import type { NormalizedToolCall } from '../types/provider-tool.types';
import { requestedToolsOf } from '../utilities/pending-search.utility';
import { withHiddenThinkingBilled } from '../utilities/hidden-thinking-usage.utility';
import { classifyModelTurn, isUnansweredTurn } from '../utilities/model-turn.utility';
import type { RequestedTool } from '../types/search-continuation.types';
import { OPENAI_TOOL_CALLS_FINISH_REASON } from '../constants/provider-tool.constants';
import { ANTHROPIC_PAUSED_FINISH_REASON } from '../constants/anthropic-native-transport.constants';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from './context-assembly.manager';
import { type StreamCancellationService } from '../services/stream-cancellation.service';
import { openStreamStop } from '../utilities/ollama-stop.utility';
import { audioUsageOf } from '../utilities/audio-usage.utility';
import { type ProviderStreamExecutor } from './provider-stream-executor.manager';
import { AiStreamProtocol } from '../../../common/enums';
import { openAiStreamTarget } from '../utilities/openai-responses-stream-target.utility';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import {
  buildAnthropicMessagesUrl,
  buildAnthropicNativeHeaders,
} from '../utilities/anthropic-messages-response.utility';
import { withConnectorGatewayHeaders } from '../utilities/connector-gateway-headers.utility';
import type {
  StreamContext,
  StreamExecutionInput,
  StreamExecutionResult,
} from '../types/stream-execution.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import { type NativeToolCatalogManager } from './native-tool-catalog.manager';
import {
  shouldUseGeminiNativeRequest,
  toolDialectForProtocol,
  usesAnthropicNativeTransport,
} from '../utilities/provider-request-shape.utility';
import { estimatePromptTokens } from '../utilities/prompt-estimate.utility';
import { reasoningDurationOf } from '../utilities/reasoning-duration.utility';
import { type ProviderRequestBodyManager } from './provider-request-body.manager';
import { type ProviderConnectorConfigManager } from './provider-connector-config.manager';
import { type ProviderTransportManager } from './provider-transport.manager';
import type { StreamCloudRequest } from '../types/chat-execution-collaborators.types';
import { SimulatedStreamManager } from './simulated-stream.manager';

/**
 * Dispatches a streamable candidate to the right transport: native SSE for cloud +
 * llama.cpp, native NDJSON for the Ollama connector, and a simulated chunked replay for
 * local Ollama (ollama-service has no streaming endpoint). Holds and settlement stay in
 * `ChatExecutionManager`.
 */
export class ProviderStreamTransportManager {
  private readonly simulated: SimulatedStreamManager;

  constructor(
    private readonly logger: Logger,
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly toolCatalogs: NativeToolCatalogManager,
    private readonly requestBodies: ProviderRequestBodyManager,
    private readonly connectorConfig: ProviderConnectorConfigManager,
    transport: ProviderTransportManager,
    // Shared with the chokepoint, which bills the thinking of an empty reply.
    private readonly thinkingOfFailedStreams: WeakMap<Error, UnbilledThinkingSpend>,
    private readonly providerStreamExecutor: ProviderStreamExecutor | undefined,
    private readonly streamCancellation: StreamCancellationService | undefined,
  ) {
    this.simulated = new SimulatedStreamManager(
      contextAssembly,
      transport,
      providerStreamExecutor,
      streamCancellation,
    );
  }

  async dispatchStreamCandidate(
    candidate: { provider: string; model: string },
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    if (shouldUseGeminiNativeRequest(candidate.provider, context, executionOptions)) {
      return this.simulated.simulateGeminiNativeStream(
        candidate.provider,
        candidate.model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
      );
    }
    if (candidate.provider === OLLAMA_PROVIDER) {
      return this.simulated.simulateOllamaStream(
        candidate.model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
      );
    }
    return candidate.provider === LLAMACPP_PROVIDER ||
      candidate.provider === LLAMACPP_CONNECTOR_PROVIDER
      ? this.streamLlamacpp(
          candidate.provider,
          candidate.model,
          context,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          streamContext,
        )
      : this.streamCloud(
          candidate.provider,
          candidate.model,
          context,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          streamContext,
        );
  }

  private async streamCloud(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    const isOllamaConnector = provider === OLLAMA_CONNECTOR_PROVIDER;
    if (isOllamaConnector) {
      // Ollama Cloud agentic models loop on tool_calls; the native
      // streaming protocol cannot be re-driven mid-stream after the
      // client executes a tool, so we run the buffered tool loop and
      // replay the final answer as simulated chunks to keep the UI
      // animated end-to-end.
      return this.simulated.simulateOllamaCloudStream(
        provider,
        model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
      );
    }
    const { baseUrl, apiKey, gatewayHeaders } =
      await this.connectorConfig.resolveProviderConfig(provider);
    const effectiveModel = model;
    const { url, body, protocol, headers, allowedHosts, translateEvent } =
      await this.resolveStreamCloudRequest({
        provider,
        model,
        context,
        threadSettings,
        executionOptions,
        baseUrl,
        apiKey,
        isOllamaConnector,
      });
    return this.runExecutor(
      {
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider,
        model: effectiveModel,
        url,
        allowedHosts,
        headers: withConnectorGatewayHeaders(headers, gatewayHeaders),
        body,
        protocol,
        ...(translateEvent === undefined ? {} : { translateEvent }),
        startMs: startTime,
        promptTokensEstimate: estimatePromptTokens(this.contextAssembly, context),
        maxOutputTokens: executionOptions?.maxOutputTokens,
        timeoutMs: AppConfig.get().OLLAMA_GENERATE_TIMEOUT_MS,
      },
      usedFallback,
      executionOptions,
      streamContext.abortSignal,
    );
  }

  async resolveStreamCloudRequest(args: {
    provider: string;
    model: string;
    context: AssembledContext;
    threadSettings: ThreadSettings | undefined;
    executionOptions: ExecutionOptions | undefined;
    baseUrl: string;
    apiKey: string;
    isOllamaConnector: boolean;
  }): Promise<StreamCloudRequest> {
    const config = AppConfig.get();
    const { provider, model, context, threadSettings, executionOptions, baseUrl, apiKey } = args;
    // Every branch below builds its URL from the admin-configured connector
    // baseUrl, which is on no static allowlist. Declared once, from the BASE
    // url — declaring the finished url would check nothing.
    const allowedHosts = declaredHost(baseUrl);
    if (args.isOllamaConnector) {
      // Native Ollama emits `message.tool_calls` complete in a single NDJSON
      // frame rather than fragmented, and the reader accumulates it the same
      // way it does OpenAI deltas.
      return {
        url: `${baseUrl}/chat`,
        allowedHosts,
        body: {
          ...this.requestBodies.ollama.buildOllamaChatRequestBody(
            model,
            context,
            threadSettings,
            executionOptions,
          ),
          stream: true,
        },
        protocol: AiStreamProtocol.OLLAMA_NDJSON,
        headers: { Authorization: `Bearer ${apiKey}` },
      };
    }
    if (usesAnthropicNativeTransport(provider, executionOptions)) {
      // F093: Anthropic's own Messages stream, with prompt-cache breakpoints.
      return {
        url: buildAnthropicMessagesUrl(baseUrl),
        allowedHosts,
        body: this.requestBodies.anthropic.buildAnthropicMessagesRequestBody(
          model,
          context,
          threadSettings,
          executionOptions,
          true,
          true,
        ),
        protocol: AiStreamProtocol.ANTHROPIC_SSE,
        headers: buildAnthropicNativeHeaders(apiKey),
      };
    }
    return provider === ANTHROPIC_PROVIDER && config.ENABLE_ANTHROPIC_NATIVE_PDF
      ? {
          url: `${baseUrl}/chat/completions`,
          allowedHosts,
          body: this.requestBodies.anthropic.buildAnthropicNativeStreamingBody(
            model,
            context,
            threadSettings,
            executionOptions,
          ),
          protocol: AiStreamProtocol.OPENAI_SSE,
          headers: { Authorization: `Bearer ${apiKey}` },
        }
      : {
          ...openAiStreamTarget(
            provider,
            model,
            baseUrl,
            this.requestBodies.buildStreamingChatBody(
              provider,
              model,
              context,
              threadSettings,
              executionOptions,
            ),
            executionOptions?.vendorServerTools,
          ),
          allowedHosts,
          protocol: AiStreamProtocol.OPENAI_SSE,
          headers: { Authorization: `Bearer ${apiKey}` },
        };
  }

  private async streamLlamacpp(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    const config = AppConfig.get();
    return this.runExecutor(
      {
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider,
        model,
        url: `${config.LLAMACPP_SERVICE_URL}/api/v1/v1/chat/completions`,
        // ADR-144: llama.cpp inference needs a user JWT or the service token.
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: this.requestBodies.buildStreamingChatBody(
          provider,
          model,
          context,
          threadSettings,
          executionOptions,
        ),
        protocol: AiStreamProtocol.OPENAI_SSE,
        startMs: startTime,
        promptTokensEstimate: estimatePromptTokens(this.contextAssembly, context),
        maxOutputTokens: executionOptions?.maxOutputTokens,
        timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      },
      usedFallback,
      executionOptions,
      streamContext.abortSignal,
    );
  }

  async runExecutor(
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    usedFallback: boolean,
    executionOptions?: ExecutionOptions,
    callerSignal?: AbortSignal,
  ): Promise<LlmResponse> {
    const executor = this.providerStreamExecutor;
    const cancellation = this.streamCancellation;
    if (executor === undefined || cancellation === undefined) {
      throw new BusinessException('Streaming dependencies unavailable', 'STREAM_NOT_AVAILABLE');
    }
    // Lane runs (parallel/compare) register under their laneId so each model
    // can be cancelled independently; single-chat runs key off threadId. A lane
    // also follows the run's thread key, the only key the web Stop can name.
    const stop = openStreamStop(cancellation, base.laneId ?? base.threadId, base.threadId);
    // A caller that gives up on its own clock (a timed-out Compare lane) aborts
    // `callerSignal`; either one stops the provider request, so a lane nobody
    // waits for stops generating.
    const signal = withCallerAbort(stop.signal, callerSignal);
    // The request left unless the signal was already down when the stream was asked to open: the provider has the
    // prompt of every later abort, and a Stop bills it.
    const requestLeft = !signal.aborted;
    try {
      const result = await executor.run({ ...base, abortSignal: signal });
      // A stream that shows nothing when the lane's own clock runs out is released as TIMEOUT (see the method).
      this.refuseUndeliveredLaneDeadline(result.content, stop.signal, callerSignal);
      // The stream's protocol determines the tool dialect: an OpenAI-SSE run
      // fragments `arguments` as a JSON string, an Ollama-NDJSON run delivers
      // it as an object. The reader emits whichever its protocol produced.
      const dialect = toolDialectForProtocol(base.protocol);
      const toolCalls = this.toolCatalogs.extractNativeToolCalls(
        result.toolCalls,
        base.provider,
        dialect,
        executionOptions,
      );
      // With no catalog offered, a tool the model asked for anyway is kept so a promised search can be run.
      const requestedTools =
        this.toolCatalogs.resolveNativeToolCatalog(base.provider, dialect, executionOptions) ===
        undefined
          ? requestedToolsOf(result.toolCalls)
          : [];
      return this.buildExecutorResponse(
        base,
        result,
        { toolCalls, requestedTools },
        usedFallback,
        executionOptions,
      );
    } catch (error: unknown) {
      // Stop aborts the transport, which surfaces as an ordinary provider error
      // ("connect failed - This operation was aborted"). Left as-is the chain
      // reads it as this candidate failing and falls through to the next
      // provider, which keeps streaming after the user pressed Stop. Answer
      // with the same cancelled response a mid-stream stop produces, so the
      // chain ends, the prompt the provider had is billed (the Stop rule of a
      // buffered call), and the turn is stored as cancelled rather than failed.
      if (signal.aborted) {
        // The lane's own deadline, with no word shown: the throw releases the hold as TIMEOUT, and also ends here
        // the refusal a successful but empty stream raised above.
        this.refuseUndeliveredLaneDeadline('', stop.signal, callerSignal);
        return {
          content: '',
          provider: base.provider,
          model: base.model,
          inputTokens: requestLeft ? base.promptTokensEstimate : 0,
          outputTokens: 0,
          latencyMs: Date.now() - base.startMs,
          finishReason: 'cancelled',
          usedFallback,
          // A request that never left is not billed: the chokepoint releases its hold instead of settling it.
          ...(requestLeft ? {} : { requestNeverSent: true }),
        };
      }
      throw error;
    } finally {
      stop.close();
    }
  }

  /**
   * A Compare lane whose own deadline ended the stream before any word reached it delivered nothing: the lane is
   * shown as timed out, so its hold goes back as TIMEOUT instead of being billed (the rule of a buffered lane).
   * Never for a user Stop (the prompt the provider had is billed), and never for a stream that already showed text
   * (that text is billed like a Stop's).
   */
  private refuseUndeliveredLaneDeadline(
    content: string,
    stopSignal: AbortSignal,
    callerSignal: AbortSignal | undefined,
  ): void {
    if (callerSignal?.aborted === true && !stopSignal.aborted && content.trim().length === 0) {
      callerSignal.throwIfAborted();
    }
  }

  // Bug-hunt 2026-05-31, Fix 2 — when the model stopped because it hit the
  // ctx/length cap, leave a loud trail in the logs so an operator can correlate
  // a mid-sentence reply with ctx exhaustion (the FE banner is driven by
  // metadata.truncatedAtContextLimit). A `pause_turn` is the provider pausing a
  // server-tool turn: the reply is not a finished answer and nothing resumes it yet.
  private logUnfinishedStream(
    finishReason: string,
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    outputLength: number,
  ): void {
    if (finishReason === 'length') {
      this.logger.warn(
        `runExecutor: finish_reason=length — likely ctx_size exhausted; provider=${base.provider} model=${base.model} promptTokens=${String(base.promptTokensEstimate)} outputLen=${String(outputLength)}`,
      );
    } else if (finishReason === ANTHROPIC_PAUSED_FINISH_REASON) {
      this.logger.warn(
        `runExecutor: finish_reason=pause_turn — the provider paused the turn, the reply may be incomplete; provider=${base.provider} model=${base.model} outputLen=${String(outputLength)}`,
      );
    }
  }

  private buildExecutorResponse(
    base: Omit<StreamExecutionInput, 'abortSignal'>,
    result: StreamExecutionResult,
    {
      toolCalls,
      requestedTools,
    }: { toolCalls: readonly NormalizedToolCall[]; requestedTools: readonly RequestedTool[] },
    usedFallback: boolean,
    executionOptions: ExecutionOptions | undefined,
  ): LlmResponse {
    // A tool-call turn streams NO content — the model is requesting a tool,
    // not answering. This is the streaming twin of the buffered
    // CLOUD_PROVIDER_EMPTY_RESPONSE trap: without the tool-call check, every
    // successful streamed tool call would terminate the run as an empty
    // response. A web tool asked for with no catalog is the same: the turn
    // continues with that search (ADR-227), it is not a failed model.
    if (isUnansweredTurn(classifyModelTurn({ ...result, toolCalls, requestedTools }))) {
      const empty = new BusinessException(
        `Provider ${base.provider} returned no content`,
        'STREAM_EMPTY_RESPONSE',
      );
      this.thinkingOfFailedStreams.set(empty, {
        provider: base.provider,
        model: base.model,
        inputTokens: result.inputTokens,
        unreportedOutputTokens: result.unreportedOutputTokens,
      });
      throw empty;
    }
    const finishReason = result.cancelled ? 'cancelled' : (result.finishReason ?? 'stop');
    this.logUnfinishedStream(finishReason, base, result.content.length);
    return withHiddenThinkingBilled({
      content: result.content,
      provider: base.provider,
      model: base.model,
      // A Stop ends the stream before the provider's usage frame, so a
      // cancelled run is billed on the prompt estimate and the characters that
      // were actually streamed, thinking included (capped by the hold at
      // settlement), never on 0.
      inputTokens: result.cancelled
        ? (result.inputTokens ?? base.promptTokensEstimate)
        : result.inputTokens,
      outputTokens:
        result.outputTokens ?? estimateTokensFromText(`${result.content}${result.reasoning}`),
      // Absent stays absent. `settlePaygHold` defaults each to 0, which is
      // the right reading of "the provider told us nothing"; writing 0 here
      // would instead claim we measured a zero.
      ...(result.cachedPromptTokens === undefined
        ? {}
        : { cachedPromptTokens: result.cachedPromptTokens }),
      ...(result.cacheCreationPromptTokens === undefined
        ? {}
        : { cacheCreationPromptTokens: result.cacheCreationPromptTokens }),
      ...(result.reasoningTokens === undefined ? {} : { reasoningTokens: result.reasoningTokens }),
      ...result.vendorTools,
      ...((result.unreportedOutputTokens ?? 0) > 0
        ? { unreportedOutputTokens: result.unreportedOutputTokens }
        : {}),
      ...audioUsageOf(result),
      latencyMs: Date.now() - base.startMs,
      finishReason,
      usedFallback,
      // Carried so it can be persisted. Empty for a model that emits none,
      // and omitted entirely rather than stored as an empty string.
      ...(result.reasoning.trim().length > 0 ? { reasoning: result.reasoning } : {}),
      ...reasoningDurationOf(result),
      ...(toolCalls.length > 0
        ? {
            toolCalls,
            finishedForTools: finishReason === OPENAI_TOOL_CALLS_FINISH_REASON,
          }
        : {}),
      ...(requestedTools.length > 0 ? { requestedTools } : {}),
      ...this.requestBodies.params.buildSpeedReport(base, result, executionOptions),
    });
  }
}
