import { type Logger } from '@nestjs/common';
import { BusinessException } from '../../../common/errors';
import { mapWithConcurrency } from '../utilities/bounded-parallel.utility';
import { RESEARCH_TOOL_CALL_PARALLEL_LIMIT } from '../constants/research-gateway.constants';
import { type ChatStreamService } from '../services/chat-stream.service';
import { OllamaToolPhase, ProgressActorType, StreamEventType } from '../../../common/enums';
import type { VisibleProgressStatus } from '../types/stream.types';
import { type AccessControlService } from '../services/access-control.service';
import {
  executeOllamaCloudToolCall,
  executeResearchWebFetch,
  executeResearchWebSearch,
  truncateResult,
} from '../utilities/ollama-cloud-tool-runner.utility';
import {
  TOOL_GET_CRAWLED_PAGE,
  TOOL_WEB_FETCH,
  TOOL_WEB_SEARCH,
} from '../constants/ollama-cloud-tools.constants';
import { executeGetCrawledPage } from '../utilities/crawl-retrieval-tool.utility';
import { admitToolLoopWebCall } from '../utilities/tool-loop-web-gate.utility';
import { MODEL_TOOL_WEB_OFF_MESSAGE } from '../constants/model-research.constants';
import type { ToolLoopWebGate } from '../types/model-research.types';
import { assertProvenFetchAddress } from '../utilities/research-url-provenance.utility';
import type { ResearchAddressIndex } from '../types/research-url-provenance.types';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import type {
  OllamaCloudToolCall,
  OllamaToolTranscriptTurn,
} from '../types/ollama-cloud-tool.types';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import {
  buildToolLifecycleDescription,
  buildToolLifecycleLabel,
} from '../utilities/tool-lifecycle-label.utility';

/** Runs the tool calls of one model turn: web vetting, usage records and progress events. */
export class OllamaToolCallManager {
  constructor(
    private readonly logger: Logger,
    private readonly accessControlService: AccessControlService,
    private readonly chatStreamService: ChatStreamService,
  ) {}

  /**
   * A model's own web call, once the turn may use the web at all and it passes the same vetting and allowance every
   * other model-written query does (ADR-244 amendment). Any other tool name keeps its own answer.
   */
  private async admitModelWebCall(
    call: OllamaCloudToolCall,
    toolName: string,
    userId: string,
    gate: ToolLoopWebGate,
  ): Promise<OllamaCloudToolCall> {
    if (toolName !== TOOL_WEB_SEARCH && toolName !== TOOL_WEB_FETCH) {
      return call;
    }
    if (
      currentLocalOnlyTurn() !== undefined ||
      !(await this.accessControlService.hasResearchAccess(userId))
    ) {
      throw new BusinessException(MODEL_TOOL_WEB_OFF_MESSAGE, 'OLLAMA_TOOL_CALL_FAILED');
    }
    return admitToolLoopWebCall(call, gate);
  }

  /**
   * Resolves one call's result text: `get_crawled_page` from memory (no
   * network, no feature-usage record — the crawl that produced this content
   * was already metered when it ran), everything else via
   * `executeOllamaCloudToolCall`'s proxy to Ollama Cloud's own hosted
   * endpoints. Split out of `executeToolCalls` purely to keep that method
   * under the file's line-count budget; throws exactly like the call it
   * replaces, so the caller's existing catch block is unchanged.
   */
  private async dispatchOneToolCall(
    call: OllamaCloudToolCall,
    toolName: string,
    callId: string,
    args: {
      baseUrl: string;
      apiKey: string;
      timeoutMs: number;
      userId: string;
      usageRunId: string;
      iteration: number;
      crawlRetrieval?: CrawlRetrievalContext;
      provenAddresses: ResearchAddressIndex;
      webGate: ToolLoopWebGate;
      stopSignal?: AbortSignal | undefined;
    },
  ): Promise<string> {
    if (toolName === TOOL_GET_CRAWLED_PAGE) {
      return args.crawlRetrieval === undefined
        ? truncateResult(JSON.stringify({ error: 'No crawled pages are available for this turn.' }))
        : executeGetCrawledPage(call, args.crawlRetrieval);
    }
    if (toolName === TOOL_WEB_FETCH) {
      assertProvenFetchAddress(call, args.provenAddresses);
    }
    const admitted = await this.admitModelWebCall(call, toolName, args.userId, args.webGate);
    if (toolName === TOOL_WEB_FETCH) {
      return executeResearchWebFetch(admitted, {
        userId: args.userId,
        onDispatch: async () =>
          this.accessControlService.recordFeatureUsage(
            args.userId,
            'WEB_FETCH',
            `${args.usageRunId}:${String(args.iteration)}:${callId}`,
          ),
        signal: args.stopSignal,
      });
    }
    const hosted = {
      baseUrl: args.baseUrl,
      apiKey: args.apiKey,
      timeoutMs: args.timeoutMs,
      signal: args.stopSignal,
    };
    const recordUsage = async (): Promise<void> =>
      this.accessControlService.recordFeatureUsage(
        args.userId,
        toolName === TOOL_WEB_SEARCH ? 'WEB_SEARCH' : 'WEB_FETCH',
        `${args.usageRunId}:${String(args.iteration)}:${callId}`,
      );
    if (toolName === TOOL_WEB_SEARCH) {
      // The platform's configured providers, all in parallel (ADR-212). The hosted
      // Ollama search is only the fallback inside; usage is recorded once either way.
      return executeResearchWebSearch(admitted, {
        userId: args.userId,
        onDispatch: recordUsage,
        hosted,
      });
    }
    return executeOllamaCloudToolCall(call, { ...hosted, onDispatch: recordUsage });
  }

  // Per-turn dispatcher. A model turn's tool calls are independent of each other (each
  // names its own query or URL and the model sees the results together), so up to
  // RESEARCH_TOOL_CALL_PARALLEL_LIMIT run at once (ADR-212). The returned array is in the
  // model's call order whatever order they finish in, with each call's own id, so the
  // tool messages that follow line up with the calls. A failure is a result (the model
  // sees the error and can recover), never a reason to drop the others. Each invocation
  // tracks its own transcript entry so the FE can show ok/error per call.
  async executeToolCalls(args: {
    toolCalls: OllamaCloudToolCall[];
    baseUrl: string;
    apiKey: string;
    timeoutMs: number;
    streamThreadId: string | undefined;
    provider: string;
    model: string;
    iteration: number;
    userId: string;
    usageRunId: string;
    crawlRetrieval?: CrawlRetrievalContext;
    provenAddresses: ResearchAddressIndex;
    webGate: ToolLoopWebGate;
    stopSignal?: AbortSignal | undefined;
  }): Promise<
    Array<{ toolCallId: string; result: string; transcriptTurn: OllamaToolTranscriptTurn }>
  > {
    return mapWithConcurrency(args.toolCalls, RESEARCH_TOOL_CALL_PARALLEL_LIMIT, (call, i) =>
      this.executeOneToolCall(call, i, args),
    );
  }

  private async executeOneToolCall(
    call: OllamaCloudToolCall,
    i: number,
    args: {
      baseUrl: string;
      apiKey: string;
      timeoutMs: number;
      streamThreadId: string | undefined;
      iteration: number;
      userId: string;
      usageRunId: string;
      crawlRetrieval?: CrawlRetrievalContext;
      provenAddresses: ResearchAddressIndex;
      webGate: ToolLoopWebGate;
      stopSignal?: AbortSignal | undefined;
    },
  ): Promise<{ toolCallId: string; result: string; transcriptTurn: OllamaToolTranscriptTurn }> {
    const callStart = Date.now();
    const toolName = call.function.name;
    const callId = call.id ?? `${toolName}-${String(args.iteration)}-${String(i)}`;
    this.emitToolLifecycle(
      args.streamThreadId,
      toolName,
      call.function.arguments,
      OllamaToolPhase.STARTED,
    );
    let resultText: string;
    let ok = true;
    let errorMessage: string | undefined;
    try {
      resultText = await this.dispatchOneToolCall(call, toolName, callId, args);
    } catch (error: unknown) {
      ok = false;
      errorMessage = error instanceof Error ? error.message : 'unknown';
      // Surface the error to the model so it can recover (e.g. retry
      // with a different URL). Truncate for safety.
      resultText = truncateResult(JSON.stringify({ error: errorMessage, tool: toolName }));
      this.logger.warn(
        `executeToolCalls: tool=${toolName} call_id=${callId} failed — ${errorMessage}`,
      );
    }
    this.emitToolLifecycle(
      args.streamThreadId,
      toolName,
      call.function.arguments,
      OllamaToolPhase.COMPLETED,
    );
    const transcriptTurn: OllamaToolTranscriptTurn = {
      turn: args.iteration,
      tool: toolName,
      args: call.function.arguments,
      resultPreview: resultText.slice(0, 500),
      durationMs: Date.now() - callStart,
      ok,
      ...(errorMessage === undefined ? {} : { error: errorMessage }),
    };
    return { toolCallId: callId, result: resultText, transcriptTurn };
  }

  private emitToolLifecycle(
    threadId: string | undefined,
    toolName: string,
    toolArgs: Record<string, unknown>,
    phase: OllamaToolPhase,
  ): void {
    if (threadId === undefined) {
      return;
    }
    const label = buildToolLifecycleLabel(toolName, toolArgs, phase);
    const description = buildToolLifecycleDescription(toolName, toolArgs);
    const eventType =
      phase === OllamaToolPhase.STARTED
        ? StreamEventType.TOOL_STARTED
        : StreamEventType.TOOL_COMPLETED;
    const status: VisibleProgressStatus =
      phase === OllamaToolPhase.COMPLETED ? 'completed' : 'active';
    this.chatStreamService.emitProgressStage(threadId, eventType, {
      label,
      description,
      actorType: ProgressActorType.SYSTEM,
      actorName: 'Ollama agentic tools',
      stageId: `ollama-tool:${toolName}:${phase}`,
      status,
    });
  }
}
