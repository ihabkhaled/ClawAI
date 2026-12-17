import { Inject, Injectable } from '@nestjs/common';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel } from '@claw/shared-types';

import { CATALOG_AUDIT_CONTEXT, CATALOG_AUDIT_SERVICE_NAME } from '../constants/catalog.constants';
import type { CatalogAuditAction } from '../enums/catalog-audit-action.enum';

/**
 * One audit line per admin change to the catalogue (who, what, which domain, what changed). It goes to the service's
 * structured log, which ships to the server-logs pipeline; a failure to send never fails the change. The lines carry
 * field names and counts, never page text.
 */
@Injectable()
export class CatalogAuditService {
  private readonly logger: StructuredLogger;

  constructor(@Inject(RabbitMQService) rabbit: RabbitMQService) {
    this.logger = new StructuredLogger(
      rabbit,
      CATALOG_AUDIT_SERVICE_NAME,
      EventPattern.LOG_SERVER,
      CATALOG_AUDIT_CONTEXT,
    );
  }

  record(
    action: CatalogAuditAction,
    actorUserId: string | null,
    message: string,
    metadata: Record<string, unknown>,
  ): void {
    this.logger.logAction({
      level: LogLevel.INFO,
      message,
      action,
      service: CATALOG_AUDIT_CONTEXT,
      userId: actorUserId ?? undefined,
      metadata,
    });
  }
}
