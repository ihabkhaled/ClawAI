import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { HIGHLIGHT_PUBLICATION_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import type { HighlightPendingFinishedJob } from '../types/highlight-outbox.types';
import {
  highlightJobDelivered,
  toHighlightFailedPayload,
  toHighlightFinishedNotification,
  toHighlightFinishedPayload,
} from '../utilities/highlight-finished-payload.utility';

/**
 * Everything one ended job announces: its auto-uploads, `highlight.job_finished` and the user's
 * notification. Every step is safe to repeat, and one failing step never stops the others.
 */
@Injectable()
export class HighlightFinishedDeliveryService {
  private readonly logger = new Logger(HighlightFinishedDeliveryService.name);

  constructor(
    private readonly rabbit: RabbitMQService,
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
  ) {}

  /** True when every step was accepted. */
  async deliver(job: HighlightPendingFinishedJob, now: Date): Promise<boolean> {
    const notification = toHighlightFinishedNotification(job, now);
    const results = [
      await this.attempt(job.id, 'uploads', () => this.enqueueUploads(job, now)),
      await this.attempt(job.id, 'event', () =>
        this.rabbit.publishConfirmed(
          EventPattern.HIGHLIGHT_JOB_FINISHED,
          toHighlightFinishedPayload(job, now),
        ),
      ),
      // Only a SYSTEM-side failure: audit-service opens one ticket from it (rule 17: safe fields only).
      await this.attempt(job.id, 'failure report', async () => {
        const failed = toHighlightFailedPayload(job, now);
        if (failed === null) return;
        await this.rabbit.publishConfirmed(EventPattern.HIGHLIGHT_JOB_FAILED, failed);
      }),
      await this.attempt(job.id, 'notification', async () => {
        if (notification === null) return;
        await this.rabbit.publishConfirmed(EventPattern.USER_NOTIFICATION_REQUESTED, notification);
      }),
    ];
    return results.every(Boolean);
  }

  private async enqueueUploads(job: HighlightPendingFinishedJob, now: Date): Promise<void> {
    if (!job.autoUpload || !highlightJobDelivered(job)) return;
    if (isHighlightResultsExpired(job, now)) return;
    await this.publications?.enqueueForJob(job.id);
  }

  private async attempt(
    jobId: string,
    step: string,
    run: () => Promise<unknown>,
  ): Promise<boolean> {
    try {
      await run();
      return true;
    } catch {
      this.logger.warn(`job ${jobId}: finished ${step} not accepted; it is retried`);
      return false;
    }
  }
}
