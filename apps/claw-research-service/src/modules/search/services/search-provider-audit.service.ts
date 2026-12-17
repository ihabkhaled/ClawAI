import { Injectable, Logger, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { AuditAction, AuditSeverity, EventPattern } from '@claw/shared-types';

import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';
import { SEARCH_PROVIDER_AUDIT_ACTIONS } from '../constants/search-provider-audit.constants';
import type { ProviderAuditFacts } from '../types/search-provider-audit.types';

/** Who changed or was told about a search provider. The key never reaches this class. */
@Injectable()
export class SearchProviderAuditService {
  private readonly logger = new Logger(SearchProviderAuditService.name);

  constructor(@Optional() private readonly rabbit?: RabbitMQService) {}

  /** Never throws: an audit line that cannot be sent is logged, and the change it describes stands. */
  record(event: SearchProviderAuditEvent, actorId: string, facts: ProviderAuditFacts): void {
    const details = {
      ...(facts.providerName === undefined ? {} : { providerName: facts.providerName }),
      ...(facts.vendor === undefined ? {} : { vendor: facts.vendor }),
      ...(facts.templateSlug === undefined ? {} : { templateSlug: facts.templateSlug }),
      ...(facts.rows === undefined ? {} : { rows: facts.rows }),
    };
    this.logger.log(
      JSON.stringify({ event, actorId, providerId: facts.providerId ?? null, ...details }),
    );
    void this.publish(event, actorId, facts.providerId, details);
  }

  private async publish(
    event: SearchProviderAuditEvent,
    actorId: string,
    providerId: string | undefined,
    details: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.rabbit?.publishConfirmed(EventPattern.AUDIT_EVENT, {
        timestamp: new Date().toISOString(),
        userId: actorId,
        action: SEARCH_PROVIDER_AUDIT_ACTIONS.get(event) ?? AuditAction.SETTINGS_CHANGE,
        severity:
          event === SearchProviderAuditEvent.CREDIT_EXHAUSTED
            ? AuditSeverity.HIGH
            : AuditSeverity.MEDIUM,
        resource: event,
        ...(providerId === undefined ? {} : { resourceId: providerId }),
        details,
      });
    } catch {
      this.logger.warn(`search_provider.audit_not_sent event=${event}`);
    }
  }
}
