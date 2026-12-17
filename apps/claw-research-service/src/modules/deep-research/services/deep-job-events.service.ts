import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  AuditAction,
  type AuditEventPayload,
  AuditSeverity,
  type DeepResearchBillingKind,
  type DeepResearchJobFinishedPayload,
  EventPattern,
} from '@claw/shared-types';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { DEEP_JOB_AUDIT_RESOURCE } from '../constants/deep-admission.constants';
import { DeepJobAuditEvent } from '../enums/deep-job-audit-event.enum';
import type { ResearchJob } from '../../../generated/prisma';

/** What a job's life writes to the bus: the audit lines and the finished event. Never waited for, never throws. */
@Injectable()
export class DeepJobEventsService {
  private readonly logger = new Logger(DeepJobEventsService.name);

  constructor(private readonly rabbit: RabbitMQService) {}

  /** Audit lines for a start, a charge and a refund. Ids and a price only, never a topic. */
  audit(job: ResearchJob, event: DeepJobAuditEvent): void {
    const payload: AuditEventPayload = {
      timestamp: new Date().toISOString(),
      correlationId: job.runId,
      userId: job.userId,
      action: event === DeepJobAuditEvent.START ? AuditAction.CREATE : AuditAction.UPDATE,
      severity: AuditSeverity.LOW,
      resource: DEEP_JOB_AUDIT_RESOURCE,
      resourceId: job.id,
      details: {
        event,
        billing: job.billing,
        size: job.size,
        origin: job.origin,
        priceMicroUsd: Number(job.priceMicroUsd),
      },
    };
    void this.send(EventPattern.AUDIT_EVENT, payload, job.id);
  }

  /** The job ended. Call it only after the row is saved (rule 17): the payload is counters and ids. */
  finished(job: ResearchJob): void {
    const payload: DeepResearchJobFinishedPayload = {
      jobId: job.id,
      ownerId: job.userId,
      correlationId: job.runId,
      status: job.status,
      stopReason: job.stopReason,
      billing: job.billing as DeepResearchBillingKind,
      pagesRead: job.pagesRead,
      sources: job.sourcesFound,
      finishedAt: (job.finishedAt ?? new Date()).toISOString(),
    };
    void this.send(EventPattern.RESEARCH_DEEP_JOB_FINISHED, payload, job.id);
  }

  private async send(pattern: EventPattern, payload: unknown, jobId: string): Promise<void> {
    try {
      await this.rabbit.publishConfirmed(pattern, payload);
    } catch (error) {
      this.logger.warn(
        `research.deep ${pattern} not sent job=${jobId}: ${describeErrorForLog(error)}`,
      );
    }
  }
}
