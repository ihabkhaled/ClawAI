import { Injectable, Logger } from '@nestjs/common';

import { NarrationKind } from '../../../common/enums/narration-kind.enum';
import {
  LONG_OUTPUT_CONTINUE_NOTE,
  LONG_OUTPUT_MAX_ROUNDS,
} from '../constants/long-input.constants';
import { NarrationService } from '../services/narration.service';
import type { ChatMessage } from '../../../generated/prisma';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { LongContinuation, LongOutputRequest } from '../types/long-input.types';
import { withContextSaveNote } from '../utilities/context-save-note.utility';
import { raiseTaint, taintedByResponse } from '../utilities/plugin-taint.utility';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import { joinedReasoningDuration } from '../utilities/reasoning-duration.utility';
import { ChatExecutionManager } from './chat-execution.manager';

/**
 * An answer cut by the output limit is continued (ADR-231): the partial answer goes back as the model's own turn with
 * a note to carry on exactly where it stopped, up to LONG_OUTPUT_MAX_ROUNDS times, and the pieces are joined into one
 * stored answer. Each continuation is metered like any call. A stop ends it.
 *
 * One continuer for every surface (rule 59, ADR-231 amendment 2026-11-28): normal chat asks the next round through
 * `execute` (`complete`), every other surface passes its own call (`completeWith`), e.g. the same lane's stream.
 */
@Injectable()
export class LongOutputManager {
  private readonly logger = new Logger(LongOutputManager.name);

  constructor(
    private readonly execution: ChatExecutionManager,
    private readonly narration: NarrationService,
  ) {}

  isCut(response: LlmResponse): boolean {
    const turn = classifyModelTurn(response);
    return turn.cutOff && turn.hasText;
  }

  /** Normal chat: each continuation goes through the same `execute` chain as the answer it continues. */
  async complete(input: LongOutputRequest): Promise<LlmResponse> {
    return this.completeWith(
      {
        response: input.response,
        context: input.context,
        threadId: input.payload.threadId,
        anchor: input.anchor,
      },
      (context) => this.execution.execute(input.payload, context, input.threadSettings, undefined),
    );
  }

  /** Any surface: `next` asks the same model for the rest, given the context with the partial answer in it. */
  async completeWith(
    input: LongContinuation,
    next: (context: AssembledContext) => Promise<LlmResponse>,
  ): Promise<LlmResponse> {
    let joined = input.response;
    for (let round = 1; round <= LONG_OUTPUT_MAX_ROUNDS && this.isCut(joined); round += 1) {
      if (input.stopped?.() === true) {
        return { ...joined, finishReason: 'cancelled' };
      }
      await this.narrate(input, round + 1);
      const reply = await this.askNext(input, joined, next);
      if (reply === null) {
        // The written part is kept, still marked cut unless the user stopped it.
        return input.stopped?.() === true ? { ...joined, finishReason: 'cancelled' } : joined;
      }
      // The words of a stopped continuation were shown and billed, so they stay in the stored answer.
      if (reply.finishReason === 'cancelled') {
        return reply.content.length === 0
          ? { ...joined, finishReason: reply.finishReason }
          : this.join(joined, reply);
      }
      if (reply.content.length === 0) {
        return { ...joined, finishReason: reply.finishReason ?? joined.finishReason };
      }
      joined = this.join(joined, reply);
      this.logger.log(
        `complete: thread=${input.threadId} model=${joined.provider}/${joined.model} round=${String(round)} chars=${String(joined.content.length)} finish=${joined.finishReason ?? 'none'}`,
      );
    }
    return joined;
  }

  /** Null when the round failed: a failed continuation never costs the user the text already written. */
  private async askNext(
    input: LongContinuation,
    partial: LlmResponse,
    next: (context: AssembledContext) => Promise<LlmResponse>,
  ): Promise<LlmResponse | null> {
    try {
      return await next(this.continuationContext(input, partial));
    } catch (error: unknown) {
      this.logger.warn(
        `complete: thread=${input.threadId} continuation failed, keeping the written part - ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    }
  }

  private async narrate(input: LongContinuation, part: number): Promise<void> {
    if (input.threadId.length === 0) {
      return;
    }
    await this.narration.append(input.threadId, {
      kind: NarrationKind.LONG_OUTPUT,
      params: { part, ...(input.lane === undefined ? {} : { model: input.lane.model }) },
      ...(input.lane === undefined ? {} : { lane: input.lane }),
    });
  }

  /** The same context with the partial answer as the model's turn and a user turn asking it to continue. */
  private continuationContext(input: LongContinuation, written: LlmResponse): AssembledContext {
    const anchor = input.anchor;
    const partial = written.content;
    // The part written so far came from a tool result or search results: what continues it is tainted too (N1).
    const context = taintedByResponse(written) ? raiseTaint(input.context) : input.context;
    if (anchor === undefined) {
      return withContextSaveNote(context, LONG_OUTPUT_CONTINUE_NOTE);
    }
    const assistantTurn: ChatMessage = {
      ...anchor,
      id: `${anchor.id}:partial`,
      role: 'ASSISTANT',
      content: partial,
      metadata: null,
    };
    const continueTurn: ChatMessage = {
      ...anchor,
      id: `${anchor.id}:continue`,
      role: 'USER',
      content: LONG_OUTPUT_CONTINUE_NOTE,
      metadata: null,
    };
    return withContextSaveNote(
      {
        ...context,
        threadMessages: [...context.threadMessages, assistantTurn, continueTurn],
      },
      LONG_OUTPUT_CONTINUE_NOTE,
    );
  }

  private join(first: LlmResponse, next: LlmResponse): LlmResponse {
    const { reasoningDurationMs: _firstDuration, ...kept } = first;
    return {
      ...kept,
      ...joinedReasoningDuration(first, next),
      content: `${first.content}${next.content}`,
      outputTokens: (first.outputTokens ?? 0) + (next.outputTokens ?? 0),
      inputTokens: (first.inputTokens ?? 0) + (next.inputTokens ?? 0),
      latencyMs: first.latencyMs + next.latencyMs,
      finishReason: next.finishReason,
      // A later round shortened to fit the credit balance must still say so on the joined answer.
      ...(next.paygClamped === true ? { paygClamped: true } : {}),
      ...(next.reasoning === undefined
        ? {}
        : { reasoning: `${first.reasoning ?? ''}${next.reasoning}` }),
    };
  }
}
