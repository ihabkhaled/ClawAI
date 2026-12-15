import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern, FeedbackType, type HighlightJobFailedPayload } from '@claw/shared-types';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { FeedbackManager } from '../managers/feedback.manager';
import {
  highlightFailureExternalKey,
  highlightFailureTitle,
  renderHighlightFailureTicket,
} from '../utilities/highlight-failure-ticket.utility';

/**
 * Opens one operator ticket per Highlight job that ended FAILED on the system side.
 *
 * The event carries codes, counts and pick names only (HighlightJobFailedPayload), and the ticket
 * is keyed on the job id, so a redelivered message finds the ticket it already opened. Nothing is
 * rethrown: live-service has already ended the job, and re-failing would only dead-letter the message.
 */
@Injectable()
export class HighlightJobFailedConsumer implements OnModuleInit {
  private readonly logger = new Logger(HighlightJobFailedConsumer.name);

  constructor(
    private readonly rabbitmq: RabbitMQService,
    private readonly feedback: FeedbackManager,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbitmq.subscribe(EventPattern.HIGHLIGHT_JOB_FAILED, (raw) =>
      this.handle(raw as HighlightJobFailedPayload),
    );
    this.logger.log(`Subscribed to event: ${EventPattern.HIGHLIGHT_JOB_FAILED}`);
  }

  async handle(payload: HighlightJobFailedPayload): Promise<void> {
    try {
      const ticket = await this.feedback.createSystemTicket({
        externalKey: highlightFailureExternalKey(payload.jobId),
        type: FeedbackType.BUG_REPORT,
        title: highlightFailureTitle(payload),
        contentMarkdown: renderHighlightFailureTicket(payload),
      });
      this.logger.log(
        ticket.created
          ? `Opened ticket ${ticket.ticketNumber} for failed Highlight job ${payload.jobId}`
          : `Ticket ${ticket.ticketNumber} already exists for failed Highlight job ${payload.jobId}`,
      );
    } catch {
      this.logger.error(`Could not open a ticket for failed Highlight job ${payload.jobId}`);
    }
  }
}
