import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { AuditAction, AuditSeverity, EventPattern } from '@claw/shared-types';

import { DELIVERY_AUDIT_RESOURCE } from '../constants/delivery.constants';
import type { PendingDelivery } from '../types/delivery.types';

/** One record per confirmed send, success or not. Never the address, the file name or the bytes. */
@Injectable()
export class DeliveryAuditService {
  private readonly logger = new Logger(DeliveryAuditService.name);

  constructor(private readonly rabbitMQ: RabbitMQService) {}

  async record(userId: string, pending: PendingDelivery, errorCode: string | null): Promise<void> {
    const details = {
      channel: pending.channel,
      sizeBytes: pending.sizeBytes,
      origin: pending.origin,
      outcome: errorCode ?? 'DELIVERED',
    };
    this.logger.log(
      `delivery userId=${userId} fileId=${pending.fileId} ${JSON.stringify(details)}`,
    );
    try {
      await this.rabbitMQ.publish(EventPattern.AUDIT_EVENT, {
        timestamp: new Date().toISOString(),
        userId,
        action: AuditAction.EXPORT,
        severity: errorCode === null ? AuditSeverity.LOW : AuditSeverity.MEDIUM,
        resource: DELIVERY_AUDIT_RESOURCE,
        resourceId: pending.fileId,
        details,
      });
    } catch {
      this.logger.warn('delivery audit event was not published');
    }
  }
}
