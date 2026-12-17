import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  type DeepResearchJobOrigin,
  type DeepResearchSourcesReadyPayload,
  EventPattern,
} from '@claw/shared-types';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import type { ResearchJob } from '../../../generated/prisma';

/**
 * Tells the bus a job's sources and notes are saved and its report can be written. Ids only: the topic, the queries
 * and the page text are read from research-service by the writer, never put on the bus. Call it only after the row
 * is saved (rule 17). It returns whether the broker confirmed the message and never throws.
 */
@Injectable()
export class DeepJobSourcesReadyService {
  private readonly logger = new Logger(DeepJobSourcesReadyService.name);

  constructor(private readonly rabbit: RabbitMQService) {}

  async publish(job: ResearchJob): Promise<boolean> {
    const payload: DeepResearchSourcesReadyPayload = {
      jobId: job.id,
      ownerId: job.userId,
      correlationId: job.runId,
      origin: job.origin as DeepResearchJobOrigin,
      threadId: job.threadId,
      assistantMessageId: job.chatAssistantMessageId,
      readyAt: (job.reportRequestedAt ?? new Date()).toISOString(),
    };
    try {
      await this.rabbit.publishConfirmed(EventPattern.RESEARCH_DEEP_JOB_SOURCES_READY, payload);
      return true;
    } catch (error) {
      this.logger.warn(
        `research.deep sources_ready not sent job=${job.id}: ${describeErrorForLog(error)}`,
      );
      return false;
    }
  }
}
