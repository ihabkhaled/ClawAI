import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  AuditAction,
  type AuditEventPayload,
  AuditSeverity,
  EventPattern,
} from '@claw/shared-types';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { DEEP_JOB_AUDIT_RESOURCE } from '../constants/deep-admission.constants';
import { DeepJobAuditEvent } from '../enums/deep-job-audit-event.enum';
import type { ResearchJob } from '../../../generated/prisma';

/** What a job's life writes to the bus: its audit lines (start, charge, refund, finish). Never waited for, never throws. */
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
        // The end line also says how the job ended; counters and codes only.
        ...(event === DeepJobAuditEvent.FINISH
          ? {
              status: job.status,
              stopReason: job.stopReason,
              pagesRead: job.pagesRead,
              sources: job.sourcesFound,
            }
          : {}),
      },
    };
    void this.send(EventPattern.AUDIT_EVENT, payload, job.id);
  }

  /** An administrator's takedown: who, which job, and whether a link existed. Never the token. */
  shareTakenDown(adminId: string, jobId: string, removed: boolean): void {
    const payload: AuditEventPayload = {
      timestamp: new Date().toISOString(),
      correlationId: jobId,
      userId: adminId,
      action: AuditAction.DELETE,
      severity: AuditSeverity.MEDIUM,
      resource: DEEP_JOB_AUDIT_RESOURCE,
      resourceId: jobId,
      details: { event: DeepJobAuditEvent.SHARE_TAKEDOWN, removed },
    };
    void this.send(EventPattern.AUDIT_EVENT, payload, jobId);
  }

  /**
   * The job ended: one audit line with the end status and counters (ids and codes only). Call it only after the row is
   * saved (rule 17). Audit-service is the one consumer, through `audit.event`; there is no separate finished event.
   */
  finished(job: ResearchJob): void {
    this.audit(job, DeepJobAuditEvent.FINISH);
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
