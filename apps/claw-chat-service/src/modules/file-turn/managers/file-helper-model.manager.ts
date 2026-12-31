import { Injectable, Logger } from '@nestjs/common';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { HARD_MAX_OUTPUT_TOKENS } from '../../chat-messages/constants/execution-fast-path.constants';
import { ChatExecutionManager } from '../../chat-messages/managers/chat-execution.manager';
import type { AssembledContext } from '../../chat-messages/types/context.types';
import type { LlmResponse } from '../../chat-messages/types/execution.types';
import type { FileContentCandidate } from '../../chat-messages/types/file-writer.types';
import { classifyModelTurn } from '../../chat-messages/utilities/model-turn.utility';
import { stripWriterReasoning } from '../../chat-messages/utilities/file-writer.utility';
import { fileTryCallId } from '../../chat-messages/utilities/file-try-charge.utility';
import { isPaygRefusal } from '../../chat-messages/utilities/payg-refusal.utility';
import type { FileHelperQuestion } from '../types/file-helper-model.types';
import type { FileTurn } from '../types/file-turn.types';
import { promptOnlyContext } from '../utilities/file-helper-context.utility';
import { currentFileJob } from '../utilities/file-job.utility';

/**
 * The model calls a file step makes for itself: an Office edit plan, the summary of a video. They go
 * through the chat's own chokepoint as the user's call, so they are held, counted and paid for in
 * tokens like any answer. The admin's file writers are asked, in their order.
 */
@Injectable()
export class FileHelperModelManager {
  private readonly logger = new Logger(FileHelperModelManager.name);

  constructor(private readonly execution: ChatExecutionManager) {}

  /** The model that would write a file now, for a service that makes the calls itself. */
  async firstWriter(userId: string): Promise<FileContentCandidate | undefined> {
    return (await this.execution.fileWriters(userId))[0];
  }

  /** Null when no model gave a usable answer. A refusal for lack of credit is thrown. */
  async ask<T>(turn: FileTurn, question: FileHelperQuestion<T>): Promise<T | null> {
    const writers = await this.execution.fileWriters(turn.userId);
    for (const [index, writer] of writers.entries()) {
      // An answer cut off by the usual room is asked for once more with all of it.
      for (const room of [question.maxOutputTokens, HARD_MAX_OUTPUT_TOKENS]) {
        if (currentFileJob()?.stopped() === true) {
          return null;
        }
        const reply = await this.call(turn, question, writer, room, index);
        const isCut = reply !== null && classifyModelTurn(reply).cutOff;
        const parsed =
          reply === null || isCut ? null : question.parse(stripWriterReasoning(reply.content));
        if (parsed !== null) {
          return parsed;
        }
        if (!isCut) {
          break;
        }
      }
    }
    this.logger.warn(`ask: ${question.workflow} thread=${turn.threadId} got no usable answer`);
    return null;
  }

  private async call(
    turn: FileTurn,
    { prompt, workflow, part }: FileHelperQuestion<unknown>,
    { provider, model }: FileContentCandidate,
    maxOutputTokens: number,
    index: number,
  ): Promise<LlmResponse | null> {
    const { threadId, latest, reservation, userId } = turn;
    const signal = currentFileJob()?.signal;
    const context: AssembledContext = {
      ...promptOnlyContext(userId, latest, prompt),
      ...(signal === undefined ? {} : { callAbortSignal: signal }),
    };
    try {
      return await this.execution.callProvider(
        provider,
        model,
        context,
        Date.now(),
        false,
        undefined,
        'AUTO',
        { fastPathEnabled: false, applyShortResponseConstraint: false, maxOutputTokens },
        TokenLedgerContext.FILE_GENERATION,
        {
          surface: PaygSurface.FILE_GENERATION,
          workflow,
          threadId,
          // Named by the try, so the tokens of this call are given back if the step ends in no file (ADR-319).
          requestId: fileTryCallId(
            reservation,
            'h',
            workflow,
            part,
            String(index),
            String(maxOutputTokens),
          ),
        },
      );
    } catch (error: unknown) {
      if (isPaygRefusal(error)) {
        throw error;
      }
      const why = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`ask: ${workflow} ${provider}/${model} failed - ${why}`);
      return null;
    }
  }
}
