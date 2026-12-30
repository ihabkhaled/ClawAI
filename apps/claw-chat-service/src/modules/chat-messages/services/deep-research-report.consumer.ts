import { Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { z } from 'zod';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { DeepResearchSurfaceOutcome } from '../enums/deep-research-surface-kind.enum';
import { DeepResearchWriterOutcome } from '../enums/deep-research-writer-outcome.enum';
import { DeepResearchReportWriterManager } from '../managers/deep-research-report-writer.manager';
import { DeepResearchSurfaceRunManager } from '../managers/deep-research-surface-run.manager';
import type { DeepResearchSourcesReady } from '../types/deep-research-writer.types';
import { sleep } from '../utilities/deep-research-sleep.utility';

const sourcesReadySchema = z.object({
  jobId: z.string().min(1).max(128),
  ownerId: z.string().min(1).max(128),
  threadId: z.string().max(255).nullable().optional(),
  assistantMessageId: z.string().max(255).nullable().optional(),
});

/**
 * `research.deep_job.sources_ready` (research-service to chat-service, ids only): the sources of a job are saved and its
 * report can be written. The event is delivered at least once and to any one replica, so the writer is idempotent
 * (lock, done marker, final-state check). A throw here (research-service unreachable) makes the broker redeliver.
 *
 * BUSY means another replica holds the writer lock. It is never acked as done: this waits, bounded, and asks again, so a
 * writer killed by a deploy is taken over once its short lock ends, while a live writer's event is not spent on broker
 * retries. Still busy after the last wait: it throws and the broker's own retry path takes over.
 */
@Injectable()
export class DeepResearchReportConsumer implements OnModuleInit {
  private readonly logger = new Logger(DeepResearchReportConsumer.name);

  constructor(
    private readonly rabbitMQ: RabbitMQService,
    private readonly writer: DeepResearchReportWriterManager,
    @Optional() private readonly settings?: CachedSettingsReader,
    // Absent: every job is written as a report in its card, as normal chat does.
    @Optional() private readonly surfaces?: DeepResearchSurfaceRunManager,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbitMQ.subscribe(EventPattern.RESEARCH_DEEP_JOB_SOURCES_READY, (data: unknown) =>
      this.onSourcesReady(data),
    );
    // Subscribing creates the durable queue, so the queue is there before the first job of a newer rule is sent.
    await this.rabbitMQ.subscribe(
      EventPattern.RESEARCH_DEEP_JOB_PRICED_SOURCES_READY,
      (data: unknown) => this.onPricedSourcesReady(data),
    );
  }

  /**
   * A job of a newer price rule. Its report may be written only with a valid funding grant, and no image can give or
   * check one yet, so every such message is refused before anything is read or spent. It is acked, not thrown:
   * research-service sends it again while the job waits and ends the job without a report (all returned) if none comes.
   */
  onPricedSourcesReady(data: unknown): Promise<void> {
    const parsed = sourcesReadySchema.safeParse(data);
    const job = parsed.success ? parsed.data.jobId : 'unreadable';
    this.logger.error(
      `onPricedSourcesReady: job ${job} ${DeepResearchWriterOutcome.REFUSED_NO_GRANT}: no model is called`,
    );
    return Promise.resolve();
  }

  async onSourcesReady(data: unknown): Promise<void> {
    const parsed = sourcesReadySchema.safeParse(data);
    if (!parsed.success) {
      this.logger.warn('onSourcesReady: unreadable payload, dropped');
      return;
    }
    const s = chatSettingsRegistry.settings;
    const retries = readChatSetting(this.settings, s.deepResearchBusyRetries);
    const delayMs = readChatSetting(this.settings, s.deepResearchBusyRetryDelayMs);
    const payload = {
      jobId: parsed.data.jobId,
      ownerId: parsed.data.ownerId,
      threadId: parsed.data.threadId ?? null,
      assistantMessageId: parsed.data.assistantMessageId ?? null,
    };
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      // A job started from Compare, Consensus, Escalation or a lab is answered by that surface, not written as a report.
      const surface = await this.surfaces?.handle(payload);
      if (
        surface !== undefined &&
        surface !== DeepResearchSurfaceOutcome.NOT_A_SURFACE &&
        surface !== DeepResearchSurfaceOutcome.BUSY
      ) {
        this.logger.log(`onSourcesReady: job ${payload.jobId} surface ${surface}`);
        return;
      }
      const outcome =
        surface === DeepResearchSurfaceOutcome.BUSY
          ? DeepResearchWriterOutcome.BUSY
          : await this.writeHolding(payload);
      if (outcome === null) {
        return;
      }
      if (outcome !== DeepResearchWriterOutcome.BUSY) {
        this.logger.log(`onSourcesReady: job ${payload.jobId} ${outcome}`);
        return;
      }
      if (attempt < retries) {
        await sleep(delayMs);
      }
    }
    throw new Error(`deep research job ${payload.jobId} is still being written by another replica`);
  }

  /**
   * Writes while holding the message, but not for longer than `chat.deepResearchDeliveryHoldMs`: the broker closes a
   * consumer that holds one for 30 minutes. A longer report goes on without the message (null). If this process then
   * stops, research-service sees the writer fall silent and asks again, and the finished sections are still there.
   */
  private async writeHolding(
    payload: DeepResearchSourcesReady,
  ): Promise<DeepResearchWriterOutcome | null> {
    const holdMs = readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.deepResearchDeliveryHoldMs,
    );
    const writing = this.writer.handle(payload);
    let timer: NodeJS.Timeout | undefined;
    const held = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), holdMs);
    });
    try {
      const outcome = await Promise.race([writing, held]);
      if (outcome === null) {
        this.logger.log(`onSourcesReady: job ${payload.jobId} still writing; message released`);
        void writing
          .then((done) => this.logger.log(`onSourcesReady: job ${payload.jobId} ${done}`))
          .catch((error: unknown) =>
            this.logger.warn(
              `onSourcesReady: job ${payload.jobId} - ${error instanceof Error ? error.message : 'error'}`,
            ),
          );
      }
      return outcome;
    } finally {
      clearTimeout(timer);
    }
  }
}
