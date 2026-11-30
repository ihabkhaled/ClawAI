import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';

import {
  RBAC_ROLE_ASSIGNED_EVENT,
  RBAC_ROLE_PERMISSIONS_CHANGED_EVENT,
} from '../constants/rbac-audit.constants';
import {
  type RbacAuditRoleRef,
  type RoleAssignmentAuditInput,
  type RolePermissionsAuditInput,
} from '../types/rbac-audit.types';

/**
 * The trail of who changed whose authority: actor, target, before and after. audit-service writes
 * the row (`USER_ROLE_ASSIGNED` / `ROLE_PERMISSIONS_CHANGED`). Publishing is best effort: the change
 * is already committed, so a broker failure is logged with the same facts instead of failing the call.
 */
@Injectable()
export class RbacAuditService {
  private readonly logger = new Logger(RbacAuditService.name);

  constructor(private readonly rabbitMQService: RabbitMQService) {}

  async recordRoleAssignment(input: RoleAssignmentAuditInput): Promise<void> {
    const before = input.before ? this.toRoleRef(input.before) : null;
    await this.publish(RBAC_ROLE_ASSIGNED_EVENT, {
      actorUserId: input.actorUserId,
      targetUserId: input.targetUserId,
      change: input.change,
      before,
      after: this.toRoleRef(input.after),
      at: new Date().toISOString(),
    });
  }

  async recordRolePermissions(input: RolePermissionsAuditInput): Promise<void> {
    const before = new Set(input.before);
    const after = new Set(input.after);
    await this.publish(RBAC_ROLE_PERMISSIONS_CHANGED_EVENT, {
      actorUserId: input.actorUserId,
      roleId: input.roleId,
      roleSlug: input.roleSlug,
      change: input.change,
      before: [...input.before],
      after: [...input.after],
      added: input.after.filter((permission) => !before.has(permission)),
      removed: input.before.filter((permission) => !after.has(permission)),
      affectedUserCount: input.affectedUserCount,
      at: new Date().toISOString(),
    });
  }

  /** Copies the three audit fields only, so a wider object can never carry anything else out. */
  private toRoleRef(source: RbacAuditRoleRef): RbacAuditRoleRef {
    return { role: source.role, roleId: source.roleId, roleSlug: source.roleSlug };
  }

  private async publish(pattern: string, payload: object): Promise<void> {
    this.logger.log(`publish: ${pattern} ${JSON.stringify(payload)}`);
    try {
      await this.rabbitMQService.publish(pattern, payload);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(
        `publish: ${pattern} failed, the line above is the only record - ${message}`,
      );
    }
  }
}
