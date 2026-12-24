import { createHash } from 'node:crypto';

import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { AuditSeverity, EventPattern } from '@claw/shared-types';

import {
  AUDIT_EVENT_DETAIL_KEYS,
  AUDIT_EVENT_TEXT_MAX,
  AUDIT_ROW_ID_LENGTH,
} from '../constants/audit-event.constants';
import { AuditsService } from '../services/audits.service';

/**
 * Writes the general `audit.event`: file deliveries, deep research jobs and search provider changes.
 * It is read as untrusted input: only the listed fields are copied, and only as short plain values.
 * The event has no id of its own, so the row's id is made from its content and a repeated delivery
 * writes nothing new. A failed write is rethrown, so RabbitMQ retries it and then keeps it on the
 * dead-letter queue.
 */
@Injectable()
export class AuditEventConsumer implements OnModuleInit {
  private readonly logger = new Logger(AuditEventConsumer.name);

  constructor(
    private readonly rabbitmq: RabbitMQService,
    private readonly audits: AuditsService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbitmq.subscribe(EventPattern.AUDIT_EVENT, (raw) => this.handle(raw));
    this.logger.log(`Subscribed to event: ${EventPattern.AUDIT_EVENT}`);
  }

  async handle(raw: unknown): Promise<void> {
    const fields = this.fieldsOf(raw);
    const userId = this.text(fields.get('userId'));
    const action = this.text(fields.get('action'));
    const entityType = this.text(fields.get('resource'));
    if (userId === undefined || action === undefined || entityType === undefined) {
      this.logger.warn('handle: audit.event without a user, an action or a resource, ignored');
      return;
    }
    await this.audits.createAuditLogOnce(this.rowId(raw), {
      userId,
      action,
      entityType,
      entityId: this.text(fields.get('resourceId')),
      severity: this.severityOf(fields.get('severity')),
      ipAddress: this.text(fields.get('ipAddress')),
      details: this.detailsOf(fields),
    });
  }

  private rowId(raw: unknown): string {
    const digest = createHash('sha256').update(JSON.stringify(raw)).digest('hex');
    return digest.slice(0, AUDIT_ROW_ID_LENGTH);
  }

  private detailsOf(fields: ReadonlyMap<string, unknown>): Record<string, unknown> {
    const details = this.fieldsOf(fields.get('details'));
    const kept = AUDIT_EVENT_DETAIL_KEYS.map((key) => [key, this.plain(details.get(key))]);
    return Object.fromEntries(
      [
        ...kept,
        ['occurredAt', this.text(fields.get('timestamp'))],
        ['correlationId', this.text(fields.get('correlationId'))],
      ].filter(([, value]) => value !== undefined),
    );
  }

  private severityOf(value: unknown): AuditSeverity {
    return Object.values(AuditSeverity).find((known) => known === value) ?? AuditSeverity.LOW;
  }

  private fieldsOf(value: unknown): ReadonlyMap<string, unknown> {
    return new Map(
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? Object.entries(value)
        : [],
    );
  }

  private text(value: unknown): string | undefined {
    return typeof value === 'string' && value !== ''
      ? value.slice(0, AUDIT_EVENT_TEXT_MAX)
      : undefined;
  }

  /** Text (cut short), numbers, booleans and null; an object or a list is not stored. */
  private plain(value: unknown): string | number | boolean | null | undefined {
    return typeof value === 'number' || typeof value === 'boolean' || value === null
      ? value
      : this.text(value);
  }
}
