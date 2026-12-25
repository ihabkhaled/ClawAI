import {
  HttpStatus,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import {
  ZERO_RETENTION_PURGE_STATUSES,
  ZERO_RETENTION_RECHECK_MS,
} from '../constants/zero-retention.constants';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import { ZeroRetentionMarkerStore } from '../repositories/zero-retention-marker.store';
import { ZeroRetentionRepository } from '../repositories/zero-retention.repository';
import { ZeroRetentionRunStore } from '../repositories/zero-retention-run.store';
import type { RuntimeV2TerminalNotice } from '../types/runtime-v2-terminal-listener.types';
import type { ZeroRetentionOpenRun, ZeroRetentionTurnFilter } from '../types/zero-retention.types';
import { zeroRetentionErrorName } from '../utilities/zero-retention.utility';
import { ChatStreamBusService } from './chat-stream-bus.service';

/**
 * Zero data retention, server side (F055).
 *
 * A request carrying `X-Claw-Zero-Retention: 1` marks its turn; when the turn
 * is over for good its messages lose their content (see
 * `ZeroRetentionRepository`). Nothing is purged mid-turn: a Runtime V2 run
 * re-reads its own transcript between tool calls, so the purge waits for an
 * end state: `completed`, `failed`, `paused` or `cancelled`. A run whose server
 * died reaches none of them, so every private run is also on a list this
 * service works through; there it is purged once its state is gone.
 *
 * Logs carry identifiers and counts only — never content.
 */
@Injectable()
export class ZeroRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ZeroRetentionService.name);

  private sweep: NodeJS.Timeout | undefined;

  constructor(
    private readonly markers: ZeroRetentionMarkerStore,
    private readonly repository: ZeroRetentionRepository,
    private readonly runtimeStore: RuntimeV2Store,
    private readonly runs: ZeroRetentionRunStore,
    private readonly streamBus: ChatStreamBusService,
  ) {}

  onModuleInit(): void {
    this.runtimeStore.onTerminal(async (notice) => this.purgeRuntimeRun(notice));
    this.sweep = setInterval(() => void this.purgeEndedRuns(), ZERO_RETENTION_RECHECK_MS);
    this.sweep.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.sweep);
  }

  /**
   * Marks a chat turn. A turn that asked and cannot be marked is refused, and
   * its prompt is redacted now: answering it would promise retention we could
   * not keep.
   */
  async markChatTurn(threadId: string, userMessageId: string): Promise<void> {
    try {
      await this.markers.markTurn(userMessageId);
    } catch (error: unknown) {
      this.logger.error(
        `markChatTurn: marker failed for ${userMessageId}: ${zeroRetentionErrorName(error)}`,
      );
      await this.redact({ threadId, userMessageId });
      throw this.unavailable();
    }
  }

  /** Marks a Runtime V2 run before it is published, so its terminal event always finds the mark. */
  async markRuntimeRun(runId: string, threadId: string): Promise<void> {
    try {
      await this.markers.markRun(runId);
      await this.runs.track({ runId, threadId });
    } catch (error: unknown) {
      this.logger.error(
        `markRuntimeRun: marker failed for run ${runId}: ${zeroRetentionErrorName(error)}`,
      );
      throw this.unavailable();
    }
  }

  /** Whether a run asked for zero retention. A Redis fault reads as "yes": nothing more is kept about it. */
  async isRuntimeRunMarked(runId: string): Promise<boolean> {
    try {
      return await this.markers.isRunMarked(runId);
    } catch (error: unknown) {
      this.logger.error(
        `isRuntimeRunMarked: lookup failed for run ${runId}: ${zeroRetentionErrorName(error)}`,
      );
      return true;
    }
  }

  /** Whether a routed chat turn asked for zero retention. A Redis fault reads as "no", loudly. */
  async isChatTurnMarked(userMessageId: string): Promise<boolean> {
    try {
      return await this.markers.isTurnMarked(userMessageId);
    } catch (error: unknown) {
      this.logger.error(
        `isChatTurnMarked: lookup failed for ${userMessageId}: ${zeroRetentionErrorName(error)}`,
      );
      return false;
    }
  }

  /** Purges a finished chat turn. Never throws. */
  async purgeChatTurn(threadId: string, userMessageId: string): Promise<void> {
    await this.redact({ threadId, userMessageId });
  }

  /** Terminal listener for Runtime V2. Never throws. */
  async purgeRuntimeRun(notice: RuntimeV2TerminalNotice): Promise<void> {
    if (!ZERO_RETENTION_PURGE_STATUSES.includes(notice.status)) return;
    try {
      if (!(await this.markers.isRunMarked(notice.runId))) return;
    } catch (error: unknown) {
      this.logger.error(
        `purgeRuntimeRun: lookup failed for run ${notice.runId}: ${zeroRetentionErrorName(error)}`,
      );
      return;
    }
    const run = { runId: notice.runId, threadId: notice.threadId };
    await this.purge(run);
    // Once more a little later: a write that was on its way when the run ended lands after this purge.
    await this.quietly(run, () => this.runs.track(run));
  }

  /** Purges every listed private run that no longer works. Any replica may do it, twice is harmless. Never throws. */
  async purgeEndedRuns(): Promise<void> {
    let due: ZeroRetentionOpenRun[];
    try {
      due = await this.runs.due();
    } catch (error: unknown) {
      this.logger.error(`purgeEndedRuns: list not read: ${zeroRetentionErrorName(error)}`);
      return;
    }
    for (const run of due) {
      await this.quietly(run, async () => {
        if (await this.runs.isActive(run.runId)) await this.runs.track(run);
        else if (await this.purge(run)) await this.runs.untrack(run);
      });
    }
  }

  /** The rows, the journal and the web stream's replay copy. True when all of it worked. */
  private async purge(run: ZeroRetentionOpenRun): Promise<boolean> {
    const redacted = await this.redact({ threadId: run.threadId, runId: run.runId });
    const shortened = await this.quietly(run, () => this.runs.shortenJournal(run.runId));
    await this.streamBus.resetReplay(run.threadId);
    return redacted && shortened;
  }

  private async quietly(run: ZeroRetentionOpenRun, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error: unknown) {
      this.logger.error(
        `zero retention: cleanup step failed for run ${run.runId}: ${zeroRetentionErrorName(error)}`,
      );
      return false;
    }
  }

  private unavailable(): BusinessException {
    return new BusinessException(
      'Zero data retention cannot be guaranteed right now',
      'ZERO_RETENTION_UNAVAILABLE',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private async redact(filter: ZeroRetentionTurnFilter): Promise<boolean> {
    const subject = 'runId' in filter ? `run ${filter.runId}` : `turn ${filter.userMessageId}`;
    try {
      const count = await this.repository.redactTurn(filter);
      this.logger.log(`zero retention: redacted ${String(count)} message(s) of ${subject}`);
      return true;
    } catch (error: unknown) {
      this.logger.error(
        `zero retention: redaction failed for ${subject}: ${zeroRetentionErrorName(error)}`,
      );
      return false;
    }
  }
}
