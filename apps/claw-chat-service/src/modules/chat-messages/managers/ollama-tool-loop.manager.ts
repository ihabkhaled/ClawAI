import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { type Logger } from '@nestjs/common';
import type { CachedSettingsReader } from '@claw/shared-settings';
import { declaredHost, extractOllamaUsage } from '@claw/shared-utilities';
import { AppConfig } from '../../../app/config/app.config';
import type {
  LlmResponse,
  OllamaChatMessage,
  OllamaChatRequest,
  OllamaChatResponse,
  ToolLoopOutcome,
} from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import { type ChatStreamService } from '../services/chat-stream.service';
import { stoppedToolLoopResult } from '../utilities/stopped-tool-loop-turn.utility';
import { type AccessControlService } from '../services/access-control.service';
import { TOOL_WEB_SEARCH } from '../constants/ollama-cloud-tools.constants';
import type { ToolLoopWebAllowance, ToolLoopWebGate } from '../types/model-research.types';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  buildResearchAddressIndex,
  toolLoopProvenance,
} from '../utilities/research-url-provenance.utility';
import type { CrawlRetrievalContext } from '../types/crawl-retrieval.types';
import type {
  OllamaCloudToolCall,
  OllamaToolTranscript,
  OllamaToolTranscriptTurn,
  ToolLoopHoldLedger,
} from '../types/ollama-cloud-tool.types';
import {
  carriesMediaLink,
  searchedVideosContext,
  urlsOfEvidenceBlock,
} from '../utilities/media-link.utility';
import { keepAnswerSegment, withAnswerSegments } from '../utilities/answer-segment.utility';
import { isAbortedSignal } from '../utilities/media-metadata.utility';
import { type ProviderReplyManager } from './provider-reply.manager';
import { type ProviderRequestBodyManager } from './provider-request-body.manager';
import type {
  AttachmentDeliverer,
  SearchedVideosAdder,
} from '../types/chat-execution-collaborators.types';
import { OllamaToolCallManager } from './ollama-tool-call.manager';
import { OllamaToolTurnManager } from './ollama-tool-turn.manager';

/**
 * The Ollama Cloud agentic loop: ask, run the tool calls, ask again, until the model
 * answers or a cap is hit. Money is per turn, in `OllamaToolTurnManager`.
 */
export class OllamaToolLoopManager {
  private readonly toolTurns: OllamaToolTurnManager;
  private readonly toolCalls: OllamaToolCallManager;

  constructor(
    private readonly logger: Logger,
    accessControlService: AccessControlService,
    private readonly chatStreamService: ChatStreamService,
    private readonly requestBodies: ProviderRequestBodyManager,
    private readonly providerReplies: ProviderReplyManager,
    private readonly withSearchedVideos: SearchedVideosAdder,
    private readonly withAttachmentDelivery: AttachmentDeliverer,
    // Optional so hand-built specs keep their shape; without it the registry defaults apply.
    private readonly settings?: CachedSettingsReader,
  ) {
    this.toolTurns = new OllamaToolTurnManager(logger, accessControlService, chatStreamService);
    this.toolCalls = new OllamaToolCallManager(logger, accessControlService, chatStreamService);
  }

  // Ollama Cloud agentic tool loop.
  //
  // Posts /api/chat with tools enabled, and while the model emits
  // `tool_calls`, executes each call via /api/web_search or /api/web_fetch,
  // appends the result as a `tool` message, and re-POSTs. Returns the
  // final LlmResponse with `toolTranscript` set so the FE can render an
  // expandable trace under the assistant message.
  //
  // Caps: OLLAMA_TOOL_LOOP_MAX_ITERATIONS turns,
  // OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS wall clock (both env-overridable
  // via AppConfig — see `app.config.ts`). When either cap is hit, the
  // loop emits a TOOL_LOOP_CAP_REACHED lifecycle event and issues ONE
  // final POST without the `tools` field, forcing the model to produce a
  // text-only synthesis from the evidence already gathered. The
  // transcript carries `capReached=true` AND `gracefullyWrapped=true` on
  // that path. If the wrap-up POST itself fails, the partial accumulated
  // content is returned with `gracefullyWrapped=false` so the FE can
  // render a clear error hint instead of a misleading complete answer.
  // METERING: every turn takes its OWN PAYG hold (`<run>:turn:<n>`) and settles
  // it against that turn's own usage. So a caller must NOT reach this loop
  // through `callProvider`/`streamCandidate` - the chokepoint's hold would
  // cover the same completions a second time. Today nothing does; the loop is
  // entered directly.
  async runOllamaCloudToolLoop(args: {
    provider: string;
    model: string;
    initialBody: OllamaChatRequest;
    baseUrl: string;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    startTime: number;
    usedFallback: boolean;
    context: AssembledContext;
    streamThreadId?: string;
    crawlRetrieval?: CrawlRetrievalContext;
    holdLedger?: ToolLoopHoldLedger;
  }): Promise<LlmResponse> {
    const { provider, model, initialBody, baseUrl, apiKey, startTime, streamThreadId } = args;
    const { holdLedger = { settled: [], unsettled: 0 } } = args;
    const config = AppConfig.get();
    const url = `${baseUrl}/chat`;
    // Declared once from the connector BASE url and threaded through every
    // turn of the loop, so no hop recomputes it from its own finished url.
    const allowedHosts = declaredHost(baseUrl);
    const maxIterations = config.OLLAMA_TOOL_LOOP_MAX_ITERATIONS;
    const totalTimeoutMs = config.OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS;
    const promptText = this.requestBodies.buildPromptTextForEstimate(args.context);
    const usageRunId = `${streamThreadId ?? 'buffered'}:${String(startTime)}`;
    // What every turn and the wrap-up POST share, hold ledger included.
    const turnBase = {
      url,
      allowedHosts,
      apiKey,
      gatewayHeaders: args.gatewayHeaders,
      provider,
      model,
      initialBody,
      streamThreadId,
      maxIterations,
      totalTimeoutMs,
      userId: args.context.userId,
      usageRunId,
      promptText,
      holdLedger,
    };
    const stopSignal = args.context.userStopSignal;
    const loopResult = await this.driveToolLoopTurns({
      ...turnBase,
      stopSignal,
      baseUrl,
      startTime,
      generateTimeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
      crawlRetrieval: args.crawlRetrieval,
      context: args.context,
    });
    // At either cap with pending tool_calls, one final POST with NO `tools` makes
    // the model answer from the evidence already gathered.
    let { lastData } = loopResult;
    let gracefullyWrapped = false;
    if (loopResult.capReached && !isAbortedSignal(stopSignal)) {
      const wrapUp = await this.toolTurns.runToolLoopWrapUp({
        ...turnBase,
        stopSignal,
        messages: loopResult.messages,
        timeoutMs: config.OLLAMA_GENERATE_TIMEOUT_MS,
        // One past the last turn, so the wrap-up gets its own hold.
        iteration: loopResult.iteration + 1,
      });
      if (wrapUp !== null) {
        lastData = wrapUp;
        gracefullyWrapped = true;
      }
    }
    const result = this.finalizeToolLoopResult({
      provider,
      model,
      usedFallback: args.usedFallback,
      context: args.context,
      startTime,
      iteration: loopResult.iteration,
      capReached: loopResult.capReached,
      gracefullyWrapped,
      turns: loopResult.turns,
      lastData,
    });
    const answer = withAnswerSegments(result, loopResult.segments);
    return isAbortedSignal(stopSignal) ? stoppedToolLoopResult(answer, lastData) : answer;
  }

  // Drives the agentic turn loop until either the model stops emitting
  // tool_calls, the iteration cap, or the wall-clock budget is hit.
  // Mutates a local `messages` list with assistant + tool messages so the
  // wrap-up POST sees the full history. Returns the accumulated transcript
  // turns, the final response, and whether either cap fired.
  private async driveToolLoopTurns(args: {
    url: string;
    allowedHosts: ReadonlySet<string>;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    baseUrl: string;
    provider: string;
    model: string;
    initialBody: OllamaChatRequest;
    startTime: number;
    streamThreadId: string | undefined;
    maxIterations: number;
    totalTimeoutMs: number;
    generateTimeoutMs: number;
    userId: string;
    usageRunId: string;
    promptText: string;
    crawlRetrieval?: CrawlRetrievalContext;
    context: AssembledContext; // proves what `web_fetch` may read and vets every web call
    holdLedger: ToolLoopHoldLedger;
    stopSignal?: AbortSignal | undefined;
  }): Promise<ToolLoopOutcome> {
    const messages: OllamaChatMessage[] = [...args.initialBody.messages];
    const turns: OllamaToolTranscriptTurn[] = [];
    const segments: string[] = []; // what each tool turn said: its own bubble (ADR-289)
    let iteration = 0;
    let capReached = false;
    let lastData: OllamaChatResponse | undefined;
    // One allowance of web calls for the whole answer, whatever its turns ask (ADR-244 amendment).
    const webAllowance = this.newWebAllowance();
    while (iteration < args.maxIterations && !isAbortedSignal(args.stopSignal)) {
      iteration += 1;
      if (this.toolLoopTimedOut(args.startTime, iteration, args.totalTimeoutMs)) {
        capReached = true;
        break;
      }
      const turnResult = await this.toolTurns.postOneToolLoopTurn({
        url: args.url,
        allowedHosts: args.allowedHosts,
        apiKey: args.apiKey,
        gatewayHeaders: args.gatewayHeaders,
        initialBody: args.initialBody,
        messages,
        provider: args.provider,
        iteration,
        timeoutMs: args.generateTimeoutMs,
        userId: args.userId,
        model: args.model,
        baseRequestId: args.usageRunId,
        promptText: args.promptText,
        holdLedger: args.holdLedger,
        stopSignal: args.stopSignal,
      });
      lastData = turnResult.data;
      if (turnResult.toolCalls.length === 0 || isAbortedSignal(args.stopSignal)) break;
      this.keepToolTurnText({ ...args, segments }, turnResult.content);
      await this.advanceToolLoopWithToolCalls({
        messages,
        turns,
        turnContent: turnResult.content,
        toolCalls: turnResult.toolCalls,
        baseUrl: args.baseUrl,
        apiKey: args.apiKey,
        timeoutMs: args.generateTimeoutMs,
        streamThreadId: args.streamThreadId,
        provider: args.provider,
        model: args.model,
        iteration,
        userId: args.userId,
        usageRunId: args.usageRunId,
        crawlRetrieval: args.crawlRetrieval,
        context: args.context,
        webAllowance,
        stopSignal: args.stopSignal,
      });
    }
    if (this.toolLoopExhaustedWithPendingCalls(iteration, lastData, args.maxIterations)) {
      capReached = true;
    }
    return { iteration, capReached, turns, messages, lastData, segments };
  }

  /** A fresh allowance for one answer; its limits are the registry's, read once when the answer starts (rule 76). */
  private newWebAllowance(): ToolLoopWebAllowance {
    const { webSearchesPerAnswer, webFetchesPerAnswer } = chatSettingsRegistry.settings;
    return {
      budget: { searches: 0, fetches: 0 },
      limits: {
        searches: readChatSetting(this.settings, webSearchesPerAnswer),
        fetches: readChatSetting(this.settings, webFetchesPerAnswer),
      },
    };
  }

  private keepToolTurnText(
    args: { segments: string[]; context: AssembledContext; streamThreadId: string | undefined },
    content: string,
  ): void {
    keepAnswerSegment({
      segments: args.segments,
      content,
      context: args.context,
      threadId: args.streamThreadId,
      stream: this.chatStreamService,
    });
  }

  // Wall-clock guard for the agentic loop. Returns true (and warns) when
  // the cumulative elapsed time since loop entry exceeds the configured
  // total budget, so the outer loop can flip capReached and bail.
  private toolLoopTimedOut(startTime: number, iteration: number, totalTimeoutMs: number): boolean {
    const elapsed = Date.now() - startTime;
    if (elapsed >= totalTimeoutMs) {
      this.logger.warn(
        `runOllamaCloudToolLoop: total timeout reached after ${String(elapsed)}ms — capping at turn ${String(iteration - 1)}`,
      );
      return true;
    }
    return false;
  }

  // When the model emitted tool_calls in a turn, echo the assistant
  // message (carrying the tool_calls) back into history, dispatch every
  // tool, then append each result as a `tool` message ready for the next
  // turn's POST. Mutates `messages` and `turns` in place.
  private async advanceToolLoopWithToolCalls(args: {
    messages: OllamaChatMessage[];
    turns: OllamaToolTranscriptTurn[];
    turnContent: string;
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
    context: AssembledContext;
    webAllowance: ToolLoopWebAllowance;
    stopSignal?: AbortSignal | undefined;
  }): Promise<void> {
    const { messages, turns, turnContent, toolCalls } = args;
    // Decided before this turn's calls run, from what the model was given until now (rule 50 §12).
    const provenAddresses = buildResearchAddressIndex(
      toolLoopProvenance({
        wireMessages: messages,
        storedMessages: args.context.threadMessages,
        crawlPages: args.crawlRetrieval?.pages,
        siteUrl: AppConfig.get().PUBLIC_SITE_URL,
      }),
    );
    const webGate: ToolLoopWebGate = {
      ...args.webAllowance,
      context: args.context,
      toolSources: messages
        .filter((message) => message.role === 'tool')
        .map((message) => message.content),
    };
    messages.push({ role: 'assistant', content: turnContent, tool_calls: toolCalls });
    const toolResults = await this.toolCalls.executeToolCalls({
      toolCalls,
      baseUrl: args.baseUrl,
      apiKey: args.apiKey,
      timeoutMs: args.timeoutMs,
      streamThreadId: args.streamThreadId,
      provider: args.provider,
      model: args.model,
      iteration: args.iteration,
      userId: args.userId,
      usageRunId: args.usageRunId,
      crawlRetrieval: args.crawlRetrieval,
      provenAddresses,
      webGate,
      stopSignal: args.stopSignal,
    });
    for (const entry of toolResults) {
      messages.push({ role: 'tool', content: entry.result, tool_call_id: entry.toolCallId });
      turns.push(entry.transcriptTurn);
    }
    await this.addSearchedVideos(args, toolResults);
  }

  /**
   * A video among a model-called `web_search`'s results is treated like any other search find (ADR-271): read, maybe
   * watched, and given to the model as data after the tool results. Nothing else of the turn is sent twice.
   */
  private async addSearchedVideos(
    args: {
      messages: OllamaChatMessage[];
      context: AssembledContext;
      streamThreadId: string | undefined;
      provider: string;
      model: string;
      stopSignal?: AbortSignal | undefined;
    },
    results: ReadonlyArray<{ result: string; transcriptTurn: OllamaToolTranscriptTurn }>,
  ): Promise<void> {
    const urls = results
      .filter((entry) => entry.transcriptTurn.tool === TOOL_WEB_SEARCH)
      .flatMap((entry) => urlsOfEvidenceBlock(entry.result))
      .filter((url) => !carriesMediaLink(args.context, url));
    if (args.streamThreadId === undefined || isAbortedSignal(args.stopSignal)) {
      return;
    }
    const bare = searchedVideosContext(args.context);
    const question = latestUserTurnText(args.context.threadMessages) ?? '';
    const found = await this.withSearchedVideos(bare, args.streamThreadId, question, urls);
    if (found === bare) {
      return;
    }
    const delivered = await this.withAttachmentDelivery(
      found,
      args.provider,
      args.model,
      undefined,
    );
    const body = this.requestBodies.ollama.buildOllamaChatRequestBody(args.model, delivered);
    // A system message in the middle of a conversation is refused by some providers.
    args.messages.push(
      ...body.messages.map((message) =>
        message.role === 'system' ? { ...message, role: 'user' as const } : message,
      ),
    );
  }

  // True iff the loop hit the iteration cap AND the model was still
  // emitting tool_calls — i.e. the agent failed to converge on an answer
  // within OLLAMA_TOOL_LOOP_MAX_ITERATIONS turns.
  private toolLoopExhaustedWithPendingCalls(
    iteration: number,
    lastData: OllamaChatResponse | undefined,
    maxIterations: number,
  ): boolean {
    if (iteration < maxIterations || lastData === undefined) {
      return false;
    }
    const stillCalling = (lastData.message?.tool_calls ?? []).length > 0;
    if (stillCalling) {
      this.logger.warn(
        `runOllamaCloudToolLoop: max iterations (${String(maxIterations)}) reached with tool_calls still pending`,
      );
    }
    return stillCalling;
  }

  // Build the final LlmResponse for the agentic loop: resolves visible
  // content (falling back to a cap-reached marker if empty), computes
  // token usage + latency, and attaches the tool-transcript metadata for
  // FE rendering. When `gracefullyWrapped=true`, the lastData carries
  // the synthesized wrap-up answer; otherwise the cap-reached marker is
  // used so the user sees a clear hint rather than empty text.
  private finalizeToolLoopResult(args: {
    provider: string;
    model: string;
    usedFallback: boolean;
    context: AssembledContext;
    startTime: number;
    iteration: number;
    capReached: boolean;
    gracefullyWrapped: boolean;
    turns: OllamaToolTranscriptTurn[];
    lastData: OllamaChatResponse | undefined;
  }): LlmResponse {
    const {
      provider,
      model,
      usedFallback,
      context,
      startTime,
      iteration,
      capReached,
      gracefullyWrapped,
      turns,
      lastData,
    } = args;
    const finalContent = this.resolveFinalToolLoopContent(
      lastData,
      capReached,
      gracefullyWrapped,
      turns.length,
    );
    const promptText = this.requestBodies.buildPromptTextForEstimate(context);
    const usage = extractOllamaUsage(lastData ?? {}, { promptText, completionText: finalContent });
    const latencyMs = Date.now() - startTime;
    const transcript: OllamaToolTranscript = {
      turns,
      iterations: iteration,
      capReached,
      totalDurationMs: latencyMs,
      ...(capReached ? { gracefullyWrapped } : {}),
    };
    this.logger.log(
      `runOllamaCloudToolLoop: completed ${provider}/${model} turns=${String(turns.length)} iterations=${String(iteration)} capReached=${String(capReached)} gracefullyWrapped=${String(gracefullyWrapped)} latencyMs=${String(latencyMs)} contentLen=${String(finalContent.length)}`,
    );
    return {
      content: finalContent,
      provider,
      model,
      ...this.providerReplies.buildTokenUsageFields(usage),
      latencyMs,
      finishReason: lastData?.done_reason ?? (lastData?.done === true ? 'stop' : undefined),
      usedFallback,
      ...(turns.length > 0 ? { toolTranscript: transcript } : {}),
    };
  }

  private resolveFinalToolLoopContent(
    lastData: OllamaChatResponse | undefined,
    capReached: boolean,
    gracefullyWrapped: boolean,
    turnCount: number,
  ): string {
    const finalContent = lastData?.message?.content ?? '';
    if (finalContent.trim().length > 0) {
      return finalContent;
    }
    // Cap reached AND the wrap-up POST failed (or didn't run) — leave a
    // clear marker so the user knows the assistant ran out of budget
    // before producing a final answer.
    if (capReached && !gracefullyWrapped) {
      const config = AppConfig.get();
      return `The agentic web tool loop exceeded its safety cap (${String(config.OLLAMA_TOOL_LOOP_MAX_ITERATIONS)} turns / ${String(Math.round(config.OLLAMA_TOOL_LOOP_TOTAL_TIMEOUT_MS / 1000))}s) before the model produced a final answer, and the wrap-up synthesis call also failed. ${String(turnCount)} tool call(s) were executed — see the trace below. Please regenerate or shorten the prompt.`;
    }
    return 'The model returned no visible answer. Please regenerate.';
  }
}
