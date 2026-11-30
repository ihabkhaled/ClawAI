import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import {
  RBAC_AUDIT_ACTIONS,
  RBAC_PERMISSIONS_DETAIL_KEYS,
  RBAC_ROLE_ASSIGNED_DETAIL_KEYS,
  RBAC_ROLE_ASSIGNED_EVENT,
  RBAC_ROLE_PERMISSIONS_CHANGED_EVENT,
} from '../constants/rbac-audit.constants';
import { AuditsService } from '../services/audits.service';
import type { RbacAuditPayload, RbacAuditRoute } from '../types/rbac-audit.types';

/**
 * Writes who gave or took authority: a user's role assignment and a role's permission changes, with
 * actor, target, before and after. Only the listed fields are copied, so nothing else a publisher
 * adds reaches the store. A failed write is rethrown on purpose: this trail must not be dropped, so
 * RabbitMQ retries it and then keeps it on the dead-letter queue.
 */
@Injectable()
export class RbacAuditConsumer implements OnModuleInit {
  private readonly logger = new Logger(RbacAuditConsumer.name);

  constructor(
    private readonly rabbitmq: RabbitMQService,
    private readonly audits: AuditsService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbitmq.subscribe(RBAC_ROLE_ASSIGNED_EVENT, (raw) =>
      this.handle(
        {
          action: RBAC_AUDIT_ACTIONS.ROLE_ASSIGNED,
          entityType: 'user',
          entityIdKey: 'targetUserId',
          detailKeys: RBAC_ROLE_ASSIGNED_DETAIL_KEYS,
        },
        raw,
      ),
    );
    await this.rabbitmq.subscribe(RBAC_ROLE_PERMISSIONS_CHANGED_EVENT, (raw) =>
      this.handle(
        {
          action: RBAC_AUDIT_ACTIONS.PERMISSIONS_CHANGED,
          entityType: 'role',
          entityIdKey: 'roleId',
          detailKeys: RBAC_PERMISSIONS_DETAIL_KEYS,
        },
        raw,
      ),
    );
    this.logger.log('Subscribed to role and permission change events');
  }

  /** Copies the listed fields only. */
  private pickDetails(payload: RbacAuditPayload, keys: readonly string[]): Record<string, unknown> {
    const fields = new Map(Object.entries(payload));
    return Object.fromEntries(keys.map((key) => [key, fields.get(key) ?? null]));
  }

  async handle(route: RbacAuditRoute, raw: unknown): Promise<void> {
    if (typeof raw !== 'object' || raw === null) {
      return;
    }
    const payload = raw as RbacAuditPayload;
    const actor = payload.actorUserId;
    const target = route.entityIdKey === 'roleId' ? payload.roleId : payload.targetUserId;
    if (typeof actor !== 'string' || actor === '' || typeof target !== 'string' || target === '') {
      this.logger.warn(`handle: ${route.action} event without an actor or a target, ignored`);
      return;
    }
    await this.audits.createAuditLog({
      userId: actor,
      action: route.action,
      entityType: route.entityType,
      entityId: target,
      severity: 'HIGH',
      details: this.pickDetails(payload, route.detailKeys),
    });
  }
}
