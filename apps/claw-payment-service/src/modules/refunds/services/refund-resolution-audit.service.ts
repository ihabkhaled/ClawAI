import { Injectable } from '@nestjs/common';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel } from '@claw/shared-types';

import {
  REFUND_RESOLUTION_AUDIT_ACTION,
  REFUND_RESOLUTION_AUDIT_SERVICE_NAME,
} from '../constants/payment-compensation.constants';
import { type RefundResolutionAudit } from '../types/refund.types';

/**
 * The audit line of every closed refund. The `refund_resolutions` row is the authoritative record;
 * this line is what reaches audit-service, and a failure to send it never fails the action.
 */
@Injectable()
export class RefundResolutionAuditService {
  private readonly structuredLogger: StructuredLogger;

  constructor(rabbitMQService: RabbitMQService) {
    this.structuredLogger = new StructuredLogger(
      rabbitMQService,
      REFUND_RESOLUTION_AUDIT_SERVICE_NAME,
      EventPattern.LOG_SERVER,
      RefundResolutionAuditService.name,
    );
  }

  record(input: RefundResolutionAudit): void {
    this.structuredLogger.logAction({
      level: LogLevel.WARN,
      message: `Refund ${input.refundId} closed by hand as ${input.outcome}`,
      action: REFUND_RESOLUTION_AUDIT_ACTION,
      service: RefundResolutionAuditService.name,
      userId: input.actorUserId,
      metadata: { ...input },
    });
  }
}
