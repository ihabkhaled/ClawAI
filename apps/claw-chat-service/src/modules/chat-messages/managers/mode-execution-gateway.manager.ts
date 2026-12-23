import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import { type ChatMessage } from '../../../generated/prisma';
import { LONG_INPUT_LAB_REQUEST_KEY_PREFIX } from '../constants/long-input.constants';
import { MEDIA_STOPPED_TEXT } from '../constants/media-tools.constants';
import { MODE_PROMPT_MESSAGE_ID_PREFIX } from '../constants/model-research.constants';
import { type AssembledContext } from '../types/context.types';
import { type LlmResponse } from '../types/execution.types';
import { type LongInputResult } from '../types/long-input.types';
import { type ModeExecutionRequest } from '../types/mode-execution-gateway.types';
import { type PaygCallOptions } from '../types/payg.types';
import { continuationPaygCall, digestOf, isStoppedReading } from '../utilities/long-input.utility';
import { markTainted, taintedByResponse } from '../utilities/plugin-taint.utility';
import { ChatExecutionManager } from './chat-execution.manager';
import { SurfaceLongIoManager } from './surface-long-io.manager';
import { SurfacePromisedSearchManager } from './surface-promised-search.manager';
import { type SurfacePromisedSearchRun } from '../types/surface-promised-search.types';

/**
 * How an orchestration mode calls a model.
 *
 * Every lab mode used to build an `OllamaGenerateRequest` by hand and post it
 * straight to `/api/v1/ollama/generate`. That had three consequences nobody
 * chose:
 *
 *  - **Local only.** A lab run could use no connector, so an account with a
 *    Gemini key and no local model could not run Best-of-N at all, and no lab
 *    run could ever use the model the router would have picked.
 *  - **A different request shape.** The chat path builds provider-native bodies
 *    — Anthropic's system split, Gemini's native form, tool turns, multimodal
 *    parts — and none of that reached a lab mode.
 *  - **Two accounting paths.** The modes metered through
 *    `meterOrchestrationCall` while chat metered inside `callProvider`; the
 *    same question asked twice was priced by two different code paths.
 *
 * They were metered, to be clear — this is not a billing hole. It is one
 * mechanism where there should be one.
 *
 * This manager routes a mode through `ChatExecutionManager.callProvider`, the
 * same chokepoint chat uses, so the hold, the ceiling, the release-on-error and
 * the token ledger are shared rather than reimplemented.
 *
 * A call that answers from the user's files also reads a file too big for its
 * model in parts and continues an answer the output limit cut (ADR-231, rule
 * 59), through the same reader and continuer normal chat uses. Each call site
 * says so with `longIo`; a grader or classifier leaves it unset.
 *
 * A call whose answer the user reads sets `finishSearch`: a search it only promised, or more research it asked for
 * (ADR-227, ADR-244), runs through the one shared promised-search pipeline with the run's workspace
 * (`bundle.searchRun`), and the same model answers again. Planners, classifiers and graders never set it.
 */
@Injectable()
export class ModeExecutionGatewayManager {
  private readonly logger = new Logger(ModeExecutionGatewayManager.name);

  constructor(
    private readonly chatExecutionManager: ChatExecutionManager,
    // Optional so hand-built specs keep their shape. Absent: a call keeps the fitted cut, as before ADR-231.
    @Optional() private readonly longIo?: SurfaceLongIoManager,
    // Optional so hand-built specs keep their shape. Absent: a promised search is not finished.
    @Optional() private readonly promisedSearch?: SurfacePromisedSearchManager,
  ) {}

  async run(request: ModeExecutionRequest): Promise<LlmResponse> {
    const read = await this.readInput(request);
    if (read.answer !== null) {
      return isStoppedReading(read.answer)
        ? { ...read.answer, content: MEDIA_STOPPED_TEXT }
        : read.answer;
    }
    const context = this.withPrompt(read.context, request.prompt);

    this.logger.debug(
      `run: ${request.provider}/${request.model} ledger=${request.ledgerContext} ` +
        `history=${String(context.threadMessages.length)} ` +
        `files=${String(context.fileContents.length)} ` +
        `memories=${String(context.memories.length)}`,
    );

    const response = await this.answerAndSearch(request, context);
    return this.finishAnswer(request, context, response);
  }

  /** The call itself, then the search it promised or asked for when this is an answering call of a run. */
  private async answerAndSearch(
    request: ModeExecutionRequest,
    context: AssembledContext,
  ): Promise<LlmResponse> {
    const run: SurfacePromisedSearchRun | undefined =
      request.finishSearch === true ? request.bundle.searchRun : undefined;
    if (this.promisedSearch === undefined || run === undefined) {
      return this.call(request, context, request.paygCall);
    }
    const asked = await this.promisedSearch.offer(context, run);
    const response = await this.call(request, asked, request.paygCall);
    const threadId = context.threadMessages.at(-1)?.threadId ?? '';
    return this.promisedSearch.finish({
      response,
      context: asked,
      run,
      again: (followUp) =>
        this.call(request, followUp, continuationPaygCall(request.paygCall, threadId)),
    });
  }

  /** The bundle's context for this model: its files fitted to its own window, an oversized one read in parts. */
  private async readInput(request: ModeExecutionRequest): Promise<LongInputResult> {
    const policy = request.longIo ?? LongIoPolicy.NONE;
    if (this.longIo === undefined || policy === LongIoPolicy.NONE) {
      return { context: request.bundle.context, answer: null };
    }
    return this.longIo.read({
      context: request.bundle.context,
      provider: request.provider,
      model: request.model,
      routingMode: request.routingMode,
      threadSettings: request.bundle.threadSettings,
      policy,
      fallbackRequest: request.prompt,
      ledgerContext: request.ledgerContext,
      requestKey: `${LONG_INPUT_LAB_REQUEST_KEY_PREFIX}${digestOf(request.paygCall?.requestId ?? randomUUID())}`,
      readingLanes: request.readingLanes,
      shareNotes: true,
    });
  }

  private async finishAnswer(
    request: ModeExecutionRequest,
    context: AssembledContext,
    response: LlmResponse,
  ): Promise<LlmResponse> {
    if (this.longIo === undefined) {
      return response;
    }
    const threadId = context.threadMessages.at(-1)?.threadId ?? '';
    return this.longIo.finish({
      response,
      context,
      policy: request.longIo ?? LongIoPolicy.NONE,
      next: (continuation) =>
        this.call(request, continuation, continuationPaygCall(request.paygCall, threadId)),
    });
  }

  /**
   * One model call of a step. An answer that came from a tool result or search results taints the run's flag, so the
   * next step (a pipeline stage, a sub-task, a tier, the merge) that is handed this output starts tainted (N1).
   */
  private async call(
    request: ModeExecutionRequest,
    context: AssembledContext,
    paygCall: PaygCallOptions | undefined,
  ): Promise<LlmResponse> {
    const response = await this.provider(request, context, paygCall);
    if (taintedByResponse(response)) {
      markTainted(request.bundle.context);
      markTainted(context);
    }
    return response;
  }

  private provider(
    request: ModeExecutionRequest,
    context: AssembledContext,
    paygCall: PaygCallOptions | undefined,
  ): Promise<LlmResponse> {
    return this.chatExecutionManager.callProvider(
      request.provider,
      request.model,
      context,
      Date.now(),
      false,
      request.bundle.threadSettings,
      request.routingMode,
      request.executionOptions,
      request.ledgerContext,
      paygCall,
    );
  }

  /**
   * Appends the mode's question as a user turn.
   *
   * Appending, not replacing. A sub-task, a pipeline stage's input or a
   * verifier's question is not something the user typed, but the conversation
   * before it is still the context that makes the answer correct — and
   * replacing `threadMessages` is exactly the mistake that left the judge
   * unable to see the question it was judging.
   */
  private withPrompt(context: AssembledContext, prompt: string | undefined): AssembledContext {
    if (prompt === undefined || prompt.trim().length === 0) {
      return context;
    }
    // The mode's prompt is often the user's own request, which is already the
    // last user row (spelled out by the gateway for an attachment-only send).
    const last = context.threadMessages.at(-1);
    if (last?.role === 'USER' && last.content.trim() === prompt.trim()) {
      return context;
    }
    const synthetic = {
      id: `${MODE_PROMPT_MESSAGE_ID_PREFIX}${String(context.threadMessages.length)}`,
      threadId: context.threadMessages.at(-1)?.threadId ?? '',
      role: 'USER',
      content: prompt,
      metadata: null,
    } as unknown as ChatMessage;

    return { ...context, threadMessages: [...context.threadMessages, synthetic] };
  }
}
