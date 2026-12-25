import { Injectable, Logger, Optional } from '@nestjs/common';
import { type TokenLedgerContext } from '@claw/shared-types';
import { modelCanCallMediaTools } from '@claw/shared-utilities';

import {
  MEDIA_CLAIM_REMOVED_TEXT,
  MEDIA_CONTENT_REFUSAL_CODES,
  MEDIA_FINAL_STEP_NOTE,
  MEDIA_STOPPED_TEXT,
} from '../constants/media-tools.constants';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import { answerSegmentsField } from '../utilities/answer-segment.utility';
import { linkMedia } from '../utilities/media-gateway.utility';
import { MediaToolLoopManager } from './media-tool-loop.manager';
import type { AdvancedModelSelectionResolution } from '../types/advanced-model-selection.types';
import type { ChatContextBundle } from '../types/chat-context-gateway.types';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse, ThreadSettings } from '../types/execution.types';
import type { MediaFinalStepResult } from '../types/media-tools.types';
import type { DirectorModelAsk } from '../types/video-project-dispatch.types';
import { toolDirectorModel } from '../utilities/video-director-model.utility';
import { claimsMedia, stripMediaClaims } from '../utilities/media-claim.utility';
import { bindLabRunStop } from '../utilities/lab-run.utility';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import { turnAsksForMedia } from '../utilities/media-tool-eligibility.utility';
import { latestUserTurnText } from '../utilities/quoted-turn.utility';
import { ChatExecutionManager } from './chat-execution.manager';

/**
 * Media for the orchestration surfaces that produce MANY candidate answers (Consensus, Best-of-N,
 * Cost-Ensemble, Role Pack, Decompose, Pipeline, Escalation).
 *
 * Their candidates and sub-steps never get the media tools: N candidates would each pay for the
 * same picture. Instead the step that produces the ONE user-visible answer calls `finalize` once.
 * If (and only if) the user asked to create media and the answering model can call the tools, one
 * extra metered call runs the shared media tool loop on that model with the prepared answer as
 * background; the media rides back on the final message. Otherwise nothing is spent and the
 * answer is only cleaned of any "I generated an image" claim no tool result backs.
 */
@Injectable()
export class MediaFinalStepManager {
  private readonly logger = new Logger(MediaFinalStepManager.name);

  /** The Stop controller of each orchestrated turn in flight on this replica, by thread. */
  private readonly turns = new Map<string, AbortController>();

  constructor(
    private readonly chatExecutionManager: ChatExecutionManager,
    @Optional() private readonly mediaToolLoop?: MediaToolLoopManager,
    @Optional() private readonly chatThreadsRepository?: ChatThreadsRepository,
    @Optional() private readonly cancellation?: StreamCancellationService,
  ) {}

  /**
   * Runs a whole orchestrated turn (candidates and final step) under the thread's Stop key, so
   * `POST .../stream/:threadId/cancel` reaches it. The final step checks the controller and
   * saves "stopped" instead of making media; an in-flight media job is cancelled by the loop.
   */
  async runScoped<T>(threadId: string, work: () => Promise<T>): Promise<T> {
    const controller = this.cancellation?.register(threadId);
    if (controller !== undefined) {
      this.turns.set(threadId, controller);
      bindLabRunStop(
        () =>
          controller.signal.aborted && !StreamCancellationService.wasReplaced(controller.signal),
      );
    }
    try {
      return await work();
    } finally {
      if (controller !== undefined) {
        this.turns.delete(threadId);
        this.cancellation?.release(threadId);
      }
    }
  }

  /**
   * The Stop state of the orchestrated turn running on this thread here, if one is. It stays true after the abort, for
   * the whole turn, so a later tier or stage of the same turn does not start reading again after a Stop.
   */
  turnStop(threadId: string): (() => boolean) | undefined {
    const controller = this.turns.get(threadId);
    return controller === undefined
      ? undefined
      : () =>
          controller.signal.aborted && !StreamCancellationService.wasReplaced(controller.signal);
  }

  /** The Stop signal of the orchestrated turn running on this thread here, for a model call it makes itself. */
  turnSignal(threadId: string): AbortSignal | undefined {
    return this.turns.get(threadId)?.signal;
  }

  /** Links the media a final step made to the message that was saved for it (image, video, audio). */
  async linkSaved(
    final: MediaFinalStepResult | undefined,
    threadId: string,
    messageId: string,
  ): Promise<void> {
    const media = final?.mediaGenerations ?? [];
    if (media.length === 0 || this.chatThreadsRepository === undefined) return;
    try {
      const thread = await this.chatThreadsRepository.findById(threadId);
      if (thread === null) return;
      await Promise.all(media.map((ref) => linkMedia(ref.kind, ref.id, thread.userId, messageId)));
    } catch (error: unknown) {
      this.logger.warn(
        `linkSaved: not linked - ${error instanceof Error ? error.message : 'error'}`,
      );
    }
  }

  async finalize(input: {
    context: AssembledContext;
    threadSettings: ThreadSettings | undefined;
    provider: string;
    model: string;
    routingMode?: string | undefined;
    ledgerContext: TokenLedgerContext;
    answer: string;
  }): Promise<MediaFinalStepResult> {
    const { context, provider, model, answer } = input;
    const threadId = context.threadMessages.at(-1)?.threadId ?? '';
    const stopSignal = this.turns.get(threadId)?.signal;
    // Stop pressed during the turn: the saved message says so; no media, no synthesis text.
    if (stopSignal?.aborted === true) return { content: MEDIA_STOPPED_TEXT };
    const userText = latestUserTurnText(context.threadMessages) ?? '';
    // A turn that did not ask for media is left exactly as the orchestration produced it.
    if (!turnAsksForMedia(context, userText)) return { content: answer };
    const clean = this.withoutClaims(answer);
    // A local-only conversation: the media generators are cloud services, so none is made.
    if (currentLocalOnlyTurn() !== undefined) return { content: clean };
    if (!modelCanCallMediaTools(provider, model)) {
      return this.directMedia(context, clean, stopSignal, this.directorOf(input));
    }
    try {
      const response = await this.chatExecutionManager.callProvider(
        provider,
        model,
        this.finalStepContext(context, answer),
        Date.now(),
        false,
        input.threadSettings,
        input.routingMode,
        undefined,
        input.ledgerContext,
      );
      return this.mediaStepResult(response, clean);
    } catch (error: unknown) {
      // The media step never costs the user the answer the orchestration already produced.
      this.logger.warn(
        `finalize: media step failed, keeping the answer - ${error instanceof Error ? error.message : 'error'}`,
      );
      return { content: clean };
    }
  }

  /** What the tool-offering call left: its media, or the refusal the user has to be told about. */
  private mediaStepResult(response: LlmResponse, clean: string): MediaFinalStepResult {
    const media = response.mediaGenerations ?? [];
    const refused = response.imageMaskRefusal?.code;
    // The lab's answer stays; the refusal rides beside it so the user is told why there is no media.
    if (refused !== undefined && MEDIA_CONTENT_REFUSAL_CODES.has(refused)) {
      const afterResult = response.imageMaskRefusal?.afterResult === true;
      return {
        content: clean,
        contentRefusal: refused,
        ...(afterResult ? { contentRefusalAfterResult: true } : {}),
        ...(media.length === 0 ? {} : { mediaGenerations: media }),
      };
    }
    if (media.length === 0) return { content: clean };
    return {
      content: response.content.trim().length > 0 ? response.content : clean,
      mediaGenerations: media,
      ...answerSegmentsField(response.answerSegments),
    };
  }

  /**
   * The answering model cannot call tools (Ollama, any non-tool provider): the media is made
   * directly from the user's request, once, so those labs are not left without media.
   */
  private async directMedia(
    context: AssembledContext,
    clean: string,
    signal: AbortSignal | undefined,
    directorModel: DirectorModelAsk | undefined,
  ): Promise<MediaFinalStepResult> {
    if (this.mediaToolLoop === undefined) return { content: clean };
    try {
      const direct = await this.mediaToolLoop.generateDirect(context, signal, directorModel);
      if (direct.cancelled) return { content: MEDIA_STOPPED_TEXT };
      return {
        content: clean,
        ...(direct.generations.length === 0 ? {} : { mediaGenerations: direct.generations }),
        ...(direct.contentRefusal === undefined ? {} : { contentRefusal: direct.contentRefusal }),
      };
    } catch (error: unknown) {
      this.logger.warn(
        `directMedia: failed, keeping the answer - ${error instanceof Error ? error.message : 'error'}`,
      );
      return { content: clean };
    }
  }

  /** A hand-picked lab model that cannot call tools still writes the storyboard of its video. */
  private directorOf(input: {
    context: AssembledContext;
    provider: string;
    model: string;
    routingMode?: string | undefined;
  }): DirectorModelAsk | undefined {
    return toolDirectorModel({
      context: input.context,
      provider: input.provider,
      model: input.model,
      routingMode: input.routingMode,
      usedFallback: false,
      callProvider: (...args) => this.chatExecutionManager.callProvider(...args),
    });
  }

  /** `finalize` for the modes that hold a context bundle and a resolved model selection. */
  finalizeForBundle(
    bundle: ChatContextBundle,
    selection: AdvancedModelSelectionResolution,
    ledgerContext: TokenLedgerContext,
    answer: string,
  ): Promise<MediaFinalStepResult> {
    return this.finalize({
      context: bundle.context,
      threadSettings: bundle.threadSettings,
      provider: selection.actualProvider,
      model: selection.actualModel,
      routingMode: selection.modelSelectionMode,
      ledgerContext,
      answer,
    });
  }

  private finalStepContext(context: AssembledContext, answer: string): AssembledContext {
    const note = `${MEDIA_FINAL_STEP_NOTE}\n<prepared_answer>\n${answer}\n</prepared_answer>`;
    const existing = context.systemPrompt;
    return {
      ...context,
      mediaFinalStep: true,
      systemPrompt: existing === null || existing.length === 0 ? note : `${existing}\n\n${note}`,
    };
  }

  private withoutClaims(answer: string): string {
    if (!claimsMedia(answer)) return answer;
    const stripped = stripMediaClaims(answer);
    return stripped.length > 0 ? stripped : MEDIA_CLAIM_REMOVED_TEXT;
  }
}
