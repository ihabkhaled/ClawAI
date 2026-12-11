import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';

import {
  BACKGROUND_RUN_GIVE_UP_MS,
  BACKGROUND_RUN_HEARTBEAT_MS,
  BACKGROUND_RUN_STALE_MS,
  BACKGROUND_RUN_SWEEP_BATCH,
  BACKGROUND_RUN_SWEEP_MS,
  RUN_INTERRUPTED_MESSAGE,
} from '../constants/background-run.constants';
import { TURN_CHARGE_RETENTION_MS } from '../constants/turn-charge.constants';
import { BackgroundRunRepository } from '../repositories/background-run.repository';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { TurnChargeRepository } from '../repositories/turn-charge.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import type { TrackedBackgroundRun } from '../types/background-run.types';
import {
  runningRunIds,
  takeRunningRuns,
  useBackgroundRunJournal,
} from '../utilities/background-run.utility';

/**
 * Stores one "interrupted" reply in every thread whose lab run can no longer finish, so the page stops
 * waiting. The run is never started again, so nothing is charged twice.
 *
 * On shutdown (a redeploy sends SIGTERM) this process reports its own runs. A process that is killed
 * outright (SIGKILL, out of memory) runs no hook: its runs stop sending heartbeats, and whichever
 * replica sweeps first claims and reports each one.
 */
@Injectable()
export class InterruptedRunManager implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InterruptedRunManager.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatStreamService: ChatStreamService,
    // Optional so hand-built specs keep their shape. Without it only the shutdown notice exists.
    @Optional() private readonly backgroundRuns?: BackgroundRunRepository,
    @Optional() private readonly turnCharges?: TurnChargeRepository,
  ) {}

  onModuleInit(): void {
    if (this.backgroundRuns === undefined) {
      return;
    }
    useBackgroundRunJournal(this.backgroundRuns);
    this.timers = [
      setInterval(() => void this.beat(), BACKGROUND_RUN_HEARTBEAT_MS),
      setInterval(() => void this.sweep(), BACKGROUND_RUN_SWEEP_MS),
    ];
    for (const timer of this.timers) {
      timer.unref();
    }
    void this.sweep();
  }

  async onModuleDestroy(): Promise<void> {
    for (const timer of this.timers) {
      clearInterval(timer);
    }
    this.timers = [];
    await Promise.all(takeRunningRuns().map((run) => this.endOnShutdown(run)));
    useBackgroundRunJournal(undefined);
  }

  /** A run that could not be reported keeps its row, so a later sweep tries again. */
  private async endOnShutdown(run: TrackedBackgroundRun): Promise<void> {
    if ((await this.report(run.threadId)) && (await run.recorded)) {
      await this.backgroundRuns?.close(run.id);
    }
  }

  private async beat(): Promise<void> {
    const runIds = runningRunIds();
    if (runIds.length === 0) {
      return;
    }
    try {
      await this.backgroundRuns?.heartbeat(runIds);
    } catch (error: unknown) {
      this.logger.warn(`beat: ${error instanceof Error ? error.name : 'unknown error'}`);
    }
  }

  /** Reports a bounded batch of runs whose process died, and drops old billing claims. Never throws. */
  private async sweep(): Promise<void> {
    const runs = this.backgroundRuns;
    if (runs === undefined) {
      return;
    }
    try {
      const staleBefore = new Date(Date.now() - BACKGROUND_RUN_STALE_MS);
      const giveUpBefore = new Date(Date.now() - BACKGROUND_RUN_GIVE_UP_MS);
      const stale = await runs.findStale(staleBefore, runningRunIds(), BACKGROUND_RUN_SWEEP_BATCH);
      for (const run of stale) {
        if (!(await runs.claimStale(run.id, staleBefore))) {
          continue;
        }
        if ((await this.report(run.threadId)) || run.createdAt < giveUpBefore) {
          await runs.close(run.id);
        }
      }
      await this.turnCharges?.removeOlderThan(new Date(Date.now() - TURN_CHARGE_RETENTION_MS));
    } catch (error: unknown) {
      this.logger.warn(`sweep: ${error instanceof Error ? error.name : 'unknown error'}`);
    }
  }

  /** Never throws: a thread that cannot be written must not stop the others or the shutdown. */
  private async report(threadId: string): Promise<boolean> {
    try {
      await this.chatMessagesRepository.create({
        threadId,
        role: 'ASSISTANT',
        content: RUN_INTERRUPTED_MESSAGE,
        provider: 'system',
        model: 'interrupted',
        usedFallback: false,
        metadata: { error: true, runInterrupted: true },
      });
      this.chatStreamService.emitError(threadId, RUN_INTERRUPTED_MESSAGE);
      this.logger.warn(`report: thread ${threadId} told its run was interrupted`);
      return true;
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.name : 'unknown error';
      this.logger.error(`report: thread ${threadId} could not be told - ${reason}`);
      return false;
    }
  }
}
