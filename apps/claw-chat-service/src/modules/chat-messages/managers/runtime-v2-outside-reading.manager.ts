import { Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { RuntimeRunStoppedException } from '../../../common/errors';
import { RUNTIME_V2_FILE_NOTES_KEY } from '../constants/runtime-v2-outside-reading.constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { RuntimeV2RunStopService } from '../services/runtime-v2-run-stop.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse, ThreadSettings } from '../types/execution.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../utilities/local-only-turn.utility';
import { withPlanInputRoom } from '../utilities/plan-input-room.utility';
import { LongInputReaderManager } from './long-input-reader.manager';
import type { JsonObject } from '../../../common/types/database-json.types';

/**
 * Text from outside that an agent run reads before its first model turn: the platform link gate of a pasted link, and
 * the parts of an attachment too large for the model (ADR-231's one reader). Both only when the client declared that
 * it asks before every later change (`outsideReading`).
 */
@Injectable()
export class RuntimeV2OutsideReadingManager {
  private readonly logger = new Logger(RuntimeV2OutsideReadingManager.name);

  constructor(
    // The reader is built over the chat execution that owns the loop, so it is looked up when needed.
    private readonly moduleRef: ModuleRef,
    private readonly messages: ChatMessagesRepository,
    @Optional() private readonly runStop?: RuntimeV2RunStopService,
  ) {}

  /** The gateway request part that lets it read the typed link; nothing on a local-only turn. */
  linkRequest(
    linkText: string | undefined,
    routingMode: string,
    threadRoutingMode: string | null | undefined,
  ): { linkText?: string } {
    if (linkText === undefined) return {};
    if (localOnlyTurnOf(routingMode, threadRoutingMode, []) !== undefined) return {};
    return { linkText };
  }

  /**
   * Reads every oversized file of the first turn once, keeps the notes on the run's first message for the later
   * turns, and returns them by file id. Every part is one of the run's paid calls: admitted on the token quota, stopped
   * by the run's Stop and reported in the run's usage. A failure, or notes that could not be stored, leaves the file
   * cut; only the run's own end is thrown.
   */
  async readFiles(
    binding: RuntimeV2BoundInput,
    context: AssembledContext,
    turn: {
      words: string;
      routingMode: string;
      threadRoutingMode: string | null | undefined;
      threadSettings: ThreadSettings | undefined;
      onReply: (reply: LlmResponse) => Promise<void>;
    },
  ): Promise<Record<string, string> | undefined> {
    const oversized = new Set((context.oversizedFiles ?? []).map((file) => file.fileId));
    if (oversized.size === 0) return undefined;
    try {
      const read = await this.underRunStop(binding, (signal) =>
        runInLocalOnlyScope(localOnlyTurnOf(turn.routingMode, turn.threadRoutingMode, []), () =>
          this.moduleRef.get(LongInputReaderManager, { strict: false }).readFor({
            context,
            request: turn.words,
            // Each-part mode would answer instead of the run's own loop.
            allowEachPart: false,
            target: {
              provider: binding.provider,
              model: binding.model,
              routingMode: turn.routingMode,
              threadId: binding.threadId,
              requestKey: binding.messageId,
              threadSettings: withPlanInputRoom(turn.threadSettings, context.modelBudget),
              ledgerContext: TokenLedgerContext.CHAT,
              surface: PaygSurface.CODING_AGENT,
              signal,
              stopped: () => signal?.aborted === true,
              onReply: turn.onReply,
            },
          }),
        ),
      );
      // A stopped reading has no notes to keep.
      if (read.answer !== null) return undefined;
      const notes = Object.fromEntries(
        read.context.fileContents
          .filter((file) => oversized.has(file.id))
          .map((file) => [file.id, file.extractedText ?? '']),
      );
      // Notes the later turns cannot see are not used by this one either: the run stays marked as it was stored.
      return (await this.keep(binding.messageId, notes)) ? notes : undefined;
    } catch (error: unknown) {
      if (error instanceof RuntimeRunStoppedException) throw error;
      this.logger.warn(
        `run ${binding.runId}: large files not read - ${error instanceof Error ? error.message : 'error'}`,
      );
      return undefined;
    }
  }

  private underRunStop<T>(
    binding: RuntimeV2BoundInput,
    work: (signal: AbortSignal | undefined) => Promise<T>,
  ): Promise<T> {
    return this.runStop === undefined ? work(undefined) : this.runStop.guard(binding, work);
  }

  /** Stored over the message as it is now. False when the notes were not written. */
  private async keep(messageId: string, notes: Record<string, string>): Promise<boolean> {
    try {
      const metadata = (await this.messages.findById(messageId))?.metadata;
      if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
        return false;
      }
      await this.messages.updateMetadata(messageId, {
        ...metadata,
        [RUNTIME_V2_FILE_NOTES_KEY]: notes,
      } as JsonObject);
      return true;
    } catch (error: unknown) {
      this.logger.warn(`keep: ${error instanceof Error ? error.message : 'error'}`);
      return false;
    }
  }
}
