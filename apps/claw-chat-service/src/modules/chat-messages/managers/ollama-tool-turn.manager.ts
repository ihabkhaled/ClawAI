import { type Logger } from '@nestjs/common';
import { PaygSurface } from '@claw/shared-types';
import type { PaygHold } from '@claw/shared-entitlements';
import { extractOllamaUsage } from '@claw/shared-utilities';
import { httpRequest } from '../../../common/utilities';
import type {
  OllamaChatMessage,
  OllamaChatRequest,
  OllamaChatResponse,
} from '../types/execution.types';
import { type ChatStreamService } from '../services/chat-stream.service';
import { stoppedToolLoopTurn } from '../utilities/stopped-tool-loop-turn.utility';
import type { ToolLoopTurnResult } from '../types/ollama-stop.types';
import { ProgressActorType, StreamEventType } from '../../../common/enums';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import { withConnectorGatewayHeaders } from '../utilities/connector-gateway-headers.utility';
import { type AccessControlService } from '../services/access-control.service';
import { computeDefaultMaxTokensForProvider } from '../constants/output-token-bounds.constants';
import { OLLAMA_TOOL_LOOP_WRAPUP_INSTRUCTION } from '../constants/agentic-loop.constants';
import type { ToolLoopHoldLedger } from '../types/ollama-cloud-tool.types';
import { providerFailureCode } from '../utilities/runtime-v2-provider-failure.utility';
import {
  redactProviderText,
  toProviderHttpFailure,
} from '../utilities/provider-http-failure.utility';
import { isAbortedSignal } from '../utilities/media-metadata.utility';
import { normalizePaygProvider, settledHoldIds } from '../utilities/payg-metering.utility';
import {
  PAYG_WORKFLOW_TOOL_LOOP,
  PAYG_WORKFLOW_TOOL_LOOP_WRAPUP,
} from '../constants/payg.constants';

/**
 * One paid POST of the agentic loop, a turn or the closing wrap-up. Each takes its own
 * PAYG hold (`<run>:turn:<n>`) and settles or releases it here.
 */
export class OllamaToolTurnManager {
  constructor(
    private readonly logger: Logger,
    private readonly accessControlService: AccessControlService,
    private readonly chatStreamService: ChatStreamService,
  ) {}

  // Issues ONE final POST without the `tools` field, asking the model to
  // synthesize a comprehensive answer from the evidence already gathered.
  // Emits a TOOL_LOOP_CAP_REACHED lifecycle event before the POST so the
  // FE can render a "research budget reached" hint. Returns the parsed
  // response on success, or `null` if the POST itself fails — the caller
  // falls back to the partial accumulated content with
  // `gracefullyWrapped=false` in that case.
  async runToolLoopWrapUp(args: {
    url: string;
    allowedHosts: ReadonlySet<string>;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    initialBody: OllamaChatRequest;
    messages: OllamaChatMessage[];
    provider: string;
    timeoutMs: number;
    streamThreadId: string | undefined;
    maxIterations: number;
    totalTimeoutMs: number;
    userId: string;
    model: string;
    usageRunId: string;
    promptText: string;
    iteration: number;
    holdLedger: ToolLoopHoldLedger;
    stopSignal?: AbortSignal | undefined;
  }): Promise<OllamaChatResponse | null> {
    const { url, apiKey, initialBody, messages, provider, timeoutMs, streamThreadId } = args;
    this.emitToolLoopCapReached(streamThreadId, args.maxIterations, args.totalTimeoutMs);
    // The wrap-up is a real completion against a transcript that is now at its
    // longest, so it is the most expensive call of the run. It gets its own
    // hold like every other turn.
    const hold = await this.reserveToolLoopTurn({
      userId: args.userId,
      provider,
      model: args.model,
      baseRequestId: args.usageRunId,
      iteration: args.iteration,
      promptText: args.promptText,
      initialBody,
      wrapUp: true,
    });
    const wrappedMessages: OllamaChatMessage[] = [
      ...messages,
      { role: 'system', content: OLLAMA_TOOL_LOOP_WRAPUP_INSTRUCTION },
    ];
    // Strip the `tools` field so the model has no choice but to produce
    // a text answer. Keep every other initialBody knob (model, options,
    // temperature, …) so the wrap-up call stays consistent with the run.
    const { tools: _omittedTools, ...rest } = initialBody as OllamaChatRequest & {
      tools?: unknown;
    };
    const body: OllamaChatRequest = { ...rest, messages: wrappedMessages };
    try {
      const response = await httpRequest<OllamaChatResponse>({
        url,
        allowedHosts: args.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${apiKey}` },
          args.gatewayHeaders,
        ),
        body,
        timeoutMs,
        ...(args.stopSignal === undefined ? {} : { signal: args.stopSignal }),
      });
      if (!response.ok) {
        await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
        this.logger.warn(
          `runToolLoopWrapUp: ${provider} wrap-up POST failed status=${String(response.status)} — falling back to partial content`,
        );
        return null;
      }
      const content = response.data.message?.content ?? '';
      await this.finalizeToolLoopTurn(
        hold,
        response.data,
        args.promptText,
        content,
        args.holdLedger,
      );
      this.logger.log(
        `runToolLoopWrapUp: wrap-up synthesized ${String(content.length)} chars for ${provider}`,
      );
      return response.data;
    } catch (error: unknown) {
      await this.closeFailedWrapUp(hold, args);
      this.logger.warn(
        `runToolLoopWrapUp: wrap-up POST threw — ${error instanceof Error ? error.message : 'unknown'} — falling back to partial content`,
      );
      return null;
    }
  }

  // The wrap-up swallows its own failure and returns partial content, so its hold ends here: nothing downstream
  // knows it exists. A Stop settles it on the prompt the model had; any other failure gives it back.
  private async closeFailedWrapUp(
    hold: PaygHold,
    args: {
      stopSignal?: AbortSignal | undefined;
      promptText: string;
      holdLedger: ToolLoopHoldLedger;
    },
  ): Promise<void> {
    if (isAbortedSignal(args.stopSignal)) {
      await this.finalizeToolLoopTurn(hold, undefined, args.promptText, '', args.holdLedger);
      return;
    }
    await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
  }

  // SSE lifecycle event so the FE can render a small "research budget
  // reached — synthesizing a final answer" note under the assistant
  // message while the wrap-up POST is in flight.
  private emitToolLoopCapReached(
    threadId: string | undefined,
    maxIterations: number,
    totalTimeoutMs: number,
  ): void {
    if (threadId === undefined) {
      return;
    }
    this.chatStreamService.emitProgressStage(threadId, StreamEventType.TOOL_LOOP_CAP_REACHED, {
      label: 'Research budget reached',
      description: `Synthesizing a final answer from the evidence already gathered (cap: ${String(maxIterations)} turns / ${String(Math.round(totalTimeoutMs / 1000))}s).`,
      actorType: ProgressActorType.SYSTEM,
      actorName: 'Ollama agentic tools',
      stageId: 'ollama-tool:cap-reached',
      status: 'active',
    });
  }

  // POST one /chat turn and return the parsed message + tool_calls. Throws
  // CLOUD_PROVIDER_REQUEST_FAILED on non-2xx so the caller bubbles up to
  // the normal cloud-provider error path.
  async postOneToolLoopTurn(args: {
    url: string;
    allowedHosts: ReadonlySet<string>;
    apiKey: string;
    gatewayHeaders?: Record<string, string>;
    initialBody: OllamaChatRequest;
    messages: OllamaChatMessage[];
    provider: string;
    iteration: number;
    timeoutMs: number;
    userId: string;
    model: string;
    baseRequestId: string;
    promptText: string;
    holdLedger: ToolLoopHoldLedger;
    stopSignal?: AbortSignal | undefined;
  }): Promise<ToolLoopTurnResult> {
    const { url, apiKey, initialBody, messages, provider, iteration, timeoutMs } = args;
    const body: OllamaChatRequest = { ...initialBody, messages };
    this.logger.debug(
      `runOllamaCloudToolLoop: turn=${String(iteration)} POST ${url} messageCount=${String(messages.length)}`,
    );
    // Each turn takes its OWN hold, keyed `<run>:turn:<n>`. A ten-turn agentic
    // run is ten paid completions; billing it as one was the U11 finding, and
    // the transcript grows with every turn so the later ones are the expensive
    // ones. The turn number in the key keeps the holds distinct while a retry
    // of the same turn reuses its own.
    const hold = await this.reserveToolLoopTurn(args);
    if (isAbortedSignal(args.stopSignal)) {
      // Stopped while the hold was taken: nothing was sent, so nothing is billed.
      await this.accessControlService.releaseCredit(hold, 'CANCELLED');
      return stoppedToolLoopTurn(args.model, false);
    }
    let response: Awaited<ReturnType<typeof httpRequest<OllamaChatResponse>>>;
    try {
      response = await httpRequest<OllamaChatResponse>({
        url,
        allowedHosts: args.allowedHosts,
        method: 'POST',
        headers: withConnectorGatewayHeaders(
          { Authorization: `Bearer ${apiKey}` },
          args.gatewayHeaders,
        ),
        body,
        timeoutMs,
        ...(args.stopSignal === undefined ? {} : { signal: args.stopSignal }),
      });
    } catch (error: unknown) {
      if (isAbortedSignal(args.stopSignal)) {
        // The model had the turn: its hold settles once, on the prompt, with no output.
        await this.finalizeToolLoopTurn(hold, undefined, args.promptText, '', args.holdLedger);
        return stoppedToolLoopTurn(args.model, true);
      }
      await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
      throw error;
    }
    if (!response.ok) {
      await this.accessControlService.releaseCredit(hold, 'PROVIDER_ERROR');
      this.logger.error(
        `runOllamaCloudToolLoop: turn=${String(iteration)} ${provider} returned status=${String(response.status)} body=${redactProviderText(response.data)}`,
      );
      throw toProviderHttpFailure({
        status: response.status,
        body: response.data,
        failureCode: providerFailureCode(response.status),
        fallbackMessage: `Cloud provider ${provider} returned status ${String(response.status)}`,
      });
    }
    const toolCalls = response.data.message?.tool_calls ?? [];
    const content = response.data.message?.content ?? '';
    await this.finalizeToolLoopTurn(hold, response.data, args.promptText, content, args.holdLedger);
    this.logger.debug(
      `runOllamaCloudToolLoop: turn=${String(iteration)} contentLen=${String(content.length)} toolCalls=${String(toolCalls.length)}`,
    );
    return { data: response.data, toolCalls, content };
  }

  /** The hold for one agentic turn, or the wrap-up POST that closes the run. */
  private async reserveToolLoopTurn(args: {
    userId: string;
    provider: string;
    model: string;
    baseRequestId: string;
    iteration: number;
    promptText: string;
    initialBody: OllamaChatRequest;
    wrapUp?: boolean;
  }): Promise<PaygHold> {
    const requestedMax =
      args.initialBody.options?.num_predict ??
      computeDefaultMaxTokensForProvider(args.provider, estimateTokensFromText(args.promptText));
    return this.accessControlService.reserveCredit({
      userId: args.userId,
      requestId: `${args.baseRequestId}:turn:${String(args.iteration)}`,
      provider: normalizePaygProvider(args.provider),
      model: args.model,
      surface: PaygSurface.CHAT,
      workflow: args.wrapUp === true ? PAYG_WORKFLOW_TOOL_LOOP_WRAPUP : PAYG_WORKFLOW_TOOL_LOOP,
      promptTokens: estimateTokensFromText(args.promptText),
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: requestedMax,
    });
  }

  /** Settles one turn's hold against that turn's own usage, not the last turn's. */
  private async finalizeToolLoopTurn(
    hold: PaygHold,
    data: OllamaChatResponse | undefined,
    promptText: string,
    completionText: string,
    holdLedger: ToolLoopHoldLedger,
  ): Promise<void> {
    const usage = extractOllamaUsage(data ?? {}, {
      promptText,
      completionText: `${completionText}${data?.message?.thinking ?? ''}`,
    });
    const outcome = await this.accessControlService.finalizeCredit(hold, {
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      cachedPromptTokens: usage.cachedPromptTokens,
      reasoningTokens: usage.reasoningTokens,
    });
    if (hold.metered) {
      const settled = settledHoldIds(hold, outcome);
      holdLedger.settled.push(...settled);
      holdLedger.unsettled += settled.length === 0 ? 1 : 0;
    }
  }
}
