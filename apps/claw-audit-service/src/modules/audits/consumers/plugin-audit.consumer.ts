import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import {
  PLUGIN_AUDIT_ROUTES,
  PLUGIN_AUDIT_TEXT_MAX,
  PLUGIN_INVOKED_OK_STATUS,
} from '../constants/plugin-audit.constants';
import { AuditsService } from '../services/audits.service';
import type { PluginAuditPayload, PluginAuditRoute } from '../types/plugin-audit.types';

/**
 * Writes plugin-service's events: installs, uninstalls, tool calls, a user's own MCP server being
 * added, and a server whose tools changed. Only the listed fields are copied, and only as short plain
 * values. A failed write is rethrown, so RabbitMQ retries it and then keeps it on the dead-letter
 * queue.
 */
@Injectable()
export class PluginAuditConsumer implements OnModuleInit {
  private readonly logger = new Logger(PluginAuditConsumer.name);

  constructor(
    private readonly rabbitmq: RabbitMQService,
    private readonly audits: AuditsService,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const route of PLUGIN_AUDIT_ROUTES) {
      await this.rabbitmq.subscribe(route.pattern, (raw) => this.handle(route, raw));
      this.logger.log(`Subscribed to event: ${route.pattern}`);
    }
  }

  async handle(route: PluginAuditRoute, raw: unknown): Promise<void> {
    if (typeof raw !== 'object' || raw === null) {
      this.logger.warn(`handle: ${route.pattern} event that is not an object, ignored`);
      return;
    }
    const payload = raw as PluginAuditPayload;
    const fields = new Map(Object.entries(payload));
    const userId = this.text(fields.get('userId'));
    const target = route.targets.find((item) => this.text(fields.get(item.idKey)) !== null);
    if (userId === null || target === undefined) {
      this.logger.warn(`handle: ${route.pattern} event without a user or a target, ignored`);
      return;
    }
    await this.audits.createAuditLog({
      userId,
      action: route.pattern,
      entityType: target.entityType,
      entityId: this.text(fields.get(target.idKey)) ?? undefined,
      severity: this.severityOf(route, fields.get('status')),
      details: Object.fromEntries(
        route.detailKeys.map((key) => [key, this.plain(fields.get(key))]),
      ),
    });
  }

  /** A call that did not go through, and a server whose tools changed, are worth a second look. */
  private severityOf(route: PluginAuditRoute, status: unknown): string {
    const failedCall =
      route.pattern === EventPattern.PLUGIN_INVOKED && status !== PLUGIN_INVOKED_OK_STATUS;
    return failedCall || route.pattern === EventPattern.PLUGIN_SERVER_NEEDS_REVIEW
      ? 'MEDIUM'
      : 'LOW';
  }

  private text(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value.slice(0, PLUGIN_AUDIT_TEXT_MAX) : null;
  }

  /** Strings (cut short), numbers and booleans; an object or anything else is stored as null. */
  private plain(value: unknown): string | number | boolean | null {
    return typeof value === 'number' || typeof value === 'boolean' ? value : this.text(value);
  }
}
