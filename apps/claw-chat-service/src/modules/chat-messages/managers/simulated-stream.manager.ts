import { withCallerAbort } from '../../../common/utilities/abort-signal.utility';
import { BusinessException } from '../../../common/errors';
import { OLLAMA_PROVIDER } from '../../../common/constants';
import type { LlmResponse, ThreadSettings } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from './context-assembly.manager';
import { type StreamCancellationService } from '../services/stream-cancellation.service';
import { openStreamStop } from '../utilities/ollama-stop.utility';
import { stoppedReplayResponse } from '../utilities/stopped-replay.utility';
import type { SimulatedOllamaTarget } from '../types/ollama-stop.types';
import { type ProviderStreamExecutor } from './provider-stream-executor.manager';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import type { StreamContext } from '../types/stream-execution.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import { isAbortedSignal } from '../utilities/media-metadata.utility';
import { cancelledCall, estimatePromptTokens } from '../utilities/prompt-estimate.utility';
import { type ProviderTransportManager } from './provider-transport.manager';

/**
 * Lanes with no native stream (local Ollama, Ollama Cloud, native Gemini): fetch the
 * whole answer, then replay it as chunks under the same Stop as a real stream.
 */
export class SimulatedStreamManager {
  constructor(
    private readonly contextAssembly: ContextAssemblyManager,
    private readonly transport: ProviderTransportManager,
    private readonly providerStreamExecutor: ProviderStreamExecutor | undefined,
    private readonly streamCancellation: StreamCancellationService | undefined,
  ) {}

  // Local Ollama has no streaming HTTP endpoint, so we reuse the existing
  // buffered call and replay the result as simulated chunks for a live UI.
  simulateOllamaStream(
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    return this.replayOllamaAnswer(
      {
        provider: OLLAMA_PROVIDER,
        model,
        context,
        startTime,
        usedFallback,
        maxOutputTokens: executionOptions?.maxOutputTokens,
        streamContext,
      },
      (callContext, signal) =>
        this.transport.callOllama(
          model,
          callContext,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          signal,
        ),
    );
  }

  // Ollama Cloud streaming path. Native /api/chat streaming cannot be
  // re-driven mid-stream after the client executes a tool_call, so for
  // agentic models (deepseek-v4-pro / kimi-k2 / GLM-5.1) we MUST run
  // the buffered tool loop and replay the final answer as simulated
  // chunks. Non-agentic Ollama Cloud models simply do one buffered
  // call with no tool_calls and the same replay path applies.
  simulateOllamaCloudStream(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    return this.replayOllamaAnswer(
      {
        provider,
        model,
        context,
        startTime,
        usedFallback,
        maxOutputTokens: executionOptions?.maxOutputTokens,
        streamContext,
      },
      (callContext, signal) =>
        this.transport.callCloudProvider(
          provider,
          model,
          callContext,
          startTime,
          usedFallback,
          threadSettings,
          executionOptions,
          streamContext,
          signal,
        ),
    );
  }

  /**
   * Fetches a whole Ollama answer under the web Stop, then replays it as chunks.
   *
   * Stop aborts the request in flight. A request the model already had ends as the cancelled answer billed on the
   * prompt (never released: start-then-Stop would be free model time); one never sent bills nothing. A Stop during
   * the replay keeps the text shown so far and bills the usage the model reported for the whole answer. A caller's
   * own deadline (a timed-out Compare lane) is not a Stop and keeps throwing, so its hold goes back as TIMEOUT.
   */
  private async replayOllamaAnswer(
    target: SimulatedOllamaTarget,
    fetchAnswer: (context: AssembledContext, signal: AbortSignal) => Promise<LlmResponse>,
  ): Promise<LlmResponse> {
    const cancellation = this.streamCancellation;
    if (cancellation === undefined) {
      throw new BusinessException('Streaming dependencies unavailable', 'STREAM_NOT_AVAILABLE');
    }
    const { context, streamContext } = target;
    const stop = openStreamStop(
      cancellation,
      streamContext.laneId ?? streamContext.threadId,
      streamContext.threadId,
    );
    const signal = withCallerAbort(stop.signal, streamContext.abortSignal);
    let reachedProvider = false;
    try {
      const buffered = await fetchAnswer(
        {
          ...context,
          onProviderDispatch: () => {
            reachedProvider = true;
          },
        },
        signal,
      );
      const replay = await this.providerStreamExecutor?.runSimulated({
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider: target.provider,
        model: buffered.model,
        fullContent: buffered.content,
        // Already split out of the content by parseOllamaChatResponse (GLM's
        // bare </think>, or message.thinking). Replayed first so the live
        // reasoning panel shows it; `buffered.reasoning` is what gets stored.
        ...(buffered.reasoning === undefined ? {} : { reasoningContent: buffered.reasoning }),
        inputTokens: buffered.inputTokens,
        outputTokens: buffered.outputTokens,
        startMs: target.startTime,
        promptTokensEstimate: estimatePromptTokens(this.contextAssembly, context),
        maxOutputTokens: target.maxOutputTokens,
        abortSignal: signal,
      });
      return stop.stopped() && replay?.cancelled === true
        ? stoppedReplayResponse(buffered, replay)
        : buffered;
    } catch (error: unknown) {
      if (!stop.stopped() || isAbortedSignal(streamContext.abortSignal)) {
        throw error;
      }
      return cancelledCall(this.contextAssembly, target, reachedProvider);
    } finally {
      stop.close();
    }
  }

  async simulateGeminiNativeStream(
    provider: string,
    model: string,
    context: AssembledContext,
    startTime: number,
    usedFallback: boolean,
    threadSettings: ThreadSettings | undefined,
    executionOptions: ExecutionOptions | undefined,
    streamContext: StreamContext,
  ): Promise<LlmResponse> {
    const executor = this.providerStreamExecutor;
    const cancellation = this.streamCancellation;
    if (cancellation === undefined) {
      throw new BusinessException('Streaming dependencies unavailable', 'STREAM_NOT_AVAILABLE');
    }
    const stop = openStreamStop(
      cancellation,
      streamContext.laneId ?? streamContext.threadId,
      streamContext.threadId,
    );
    // Stop aborts the key's signal; a timed-out Compare lane aborts the caller's signal.
    const signal = withCallerAbort(stop.signal, streamContext.abortSignal);
    try {
      const buffered = await this.transport.callCloudProvider(
        provider,
        model,
        context,
        startTime,
        usedFallback,
        threadSettings,
        executionOptions,
        streamContext,
        signal,
      );
      if (executor === undefined) {
        return buffered;
      }
      const replay = await executor.runSimulated({
        threadId: streamContext.threadId,
        messageId: streamContext.messageId,
        laneId: streamContext.laneId,
        parallelGroupId: streamContext.parallelGroupId,
        provider,
        model: buffered.model,
        fullContent: buffered.content,
        inputTokens: buffered.inputTokens,
        outputTokens: buffered.outputTokens,
        startMs: startTime,
        promptTokensEstimate: estimatePromptTokens(this.contextAssembly, context),
        maxOutputTokens: executionOptions?.maxOutputTokens,
        abortSignal: signal,
      });
      return replay.cancelled
        ? {
            ...buffered,
            content: replay.content,
            outputTokens: replay.outputTokens ?? estimateTokensFromText(replay.content),
            finishReason: 'cancelled',
          }
        : buffered;
    } catch (error: unknown) {
      if (signal.aborted) {
        throw new BusinessException('Generation cancelled', 'STREAM_CANCELLED');
      }
      throw error;
    } finally {
      stop.close();
    }
  }
}
