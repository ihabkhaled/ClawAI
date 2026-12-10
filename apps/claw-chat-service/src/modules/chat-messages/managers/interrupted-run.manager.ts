import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';

import { RUN_INTERRUPTED_MESSAGE } from '../constants/background-run.constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import { takeRunningThreadIds } from '../utilities/background-run.utility';

/**
 * On shutdown (a redeploy sends SIGTERM), stores one "interrupted" reply in every thread whose lab run
 * is still going, so the page stops waiting. The run is never started again, so nothing is charged
 * twice. A process that is killed outright (SIGKILL, out of memory) runs no hook and stores nothing.
 */
@Injectable()
export class InterruptedRunManager implements OnModuleDestroy {
  private readonly logger = new Logger(InterruptedRunManager.name);

  constructor(
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatStreamService: ChatStreamService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await Promise.all(takeRunningThreadIds().map((threadId) => this.report(threadId)));
  }

  /** Never throws: a thread that cannot be written must not stop the others or the shutdown. */
  private async report(threadId: string): Promise<void> {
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
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.name : 'unknown error';
      this.logger.error(`report: thread ${threadId} could not be told - ${reason}`);
    }
  }
}
