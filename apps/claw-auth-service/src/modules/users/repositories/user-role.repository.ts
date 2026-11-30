import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Prisma } from '../../../generated/prisma';
import { UserRole } from '../../../common/enums';
import { lockRoleRows, lockUserRow } from '../../roles/utilities/lock-rows.utility';
import { buildTerminationData } from '../../sessions/utilities/termination-data.utility';
import {
  type AssignedRole,
  type RoleChangeInput,
  type RoleChangeOutcome,
  type RoleCreateInput,
  type RoleCreateOutcome,
  type RoleSelection,
} from '../types/user-role.types';
import { type RoleRowWithPermissions } from '../../roles/types/roles.types';

/**
 * The only writer of an account's role after sign-up. `users.role` (the JWT claim) and
 * `users.role_id` (what permissions resolve from) are written together, under row locks that a
 * role-permission edit also takes, so a check can never be made against grants that then change.
 */
@Injectable()
export class UserRoleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createWithRole(input: RoleCreateInput): Promise<RoleCreateOutcome> {
    return this.prisma.$transaction(async (tx) => {
      const target = await this.lockAndReadTarget(tx, input.selection, null);
      const after = await input.decide({ before: null, target });
      const user = await tx.user.create({
        data: { ...input.data, role: after.role, roleId: after.roleId },
      });
      return { user, after };
    });
  }

  /**
   * Writes both role columns and, when either moved, closes every open session in the same commit.
   * Null when the account no longer exists.
   */
  async changeRole(input: RoleChangeInput): Promise<RoleChangeOutcome | null> {
    return this.prisma.$transaction(async (tx) => {
      await lockUserRow(tx, input.userId);
      const current = await tx.user.findUnique({ where: { id: input.userId } });
      if (!current) {
        return null;
      }
      const target = await this.lockAndReadTarget(tx, input.selection, current.roleId);
      const before = await this.describeCurrent(tx, current.role as UserRole, current.roleId);
      const after = await input.decide({ before, target });

      const changed = before.role !== after.role || before.roleId !== after.roleId;
      const user = await tx.user.update({
        where: { id: input.userId },
        data: { ...input.profile, role: after.role, roleId: after.roleId },
      });
      const closed = changed
        ? await tx.session.updateManyAndReturn({
            where: { userId: input.userId, revokedAt: null },
            data: buildTerminationData(input.reason, new Date(), input.actorUserId),
            select: { id: true },
          })
        : [];
      return { user, before, after, changed, revokedSessionIds: closed.map((row) => row.id) };
    });
  }

  /** The role an account holds right now, with its grants. Read-only, no locks. */
  describeAccount(role: UserRole, roleId: string | null): Promise<AssignedRole> {
    return this.describeCurrent(this.prisma, role, roleId);
  }

  private async lockAndReadTarget(
    tx: Prisma.TransactionClient,
    selection: RoleSelection,
    currentRoleId: string | null,
  ): Promise<RoleRowWithPermissions | null> {
    const found = await this.findTarget(tx, selection);
    await lockRoleRows(tx, [currentRoleId, found?.id ?? null]);
    // Read again: the grants judged must be the ones committed before the lock was granted.
    return this.findTarget(tx, selection);
  }

  /** A role id names any role. An enum value names the SYSTEM role of that slug, else USER's. */
  private async findTarget(
    tx: Prisma.TransactionClient,
    selection: RoleSelection,
  ): Promise<RoleRowWithPermissions | null> {
    if (selection.roleId !== undefined) {
      return tx.role.findUnique({
        where: { id: selection.roleId },
        include: { permissions: { select: { permission: true } } },
      });
    }
    const exact = await this.findSystemRole(tx, selection.role);
    return exact || selection.role === UserRole.ADMIN
      ? exact
      : this.findSystemRole(tx, UserRole.USER);
  }

  private findSystemRole(
    tx: Prisma.TransactionClient,
    slug: string,
  ): Promise<RoleRowWithPermissions | null> {
    return tx.role.findFirst({
      where: { slug, isSystem: true },
      include: { permissions: { select: { permission: true } } },
    });
  }

  /**
   * What the account holds now. A row with no role id resolves through its enum, exactly like the
   * permission resolver does.
   */
  private async describeCurrent(
    tx: Prisma.TransactionClient,
    role: UserRole,
    roleId: string | null,
  ): Promise<AssignedRole> {
    const linked = roleId
      ? await tx.role.findUnique({
          where: { id: roleId },
          include: { permissions: { select: { permission: true } } },
        })
      : null;
    const effective =
      linked ??
      (await this.findSystemRole(tx, role === UserRole.ADMIN ? UserRole.ADMIN : UserRole.USER));
    return {
      role,
      roleId,
      roleSlug: linked?.slug ?? null,
      permissions: effective?.permissions.map((grant) => grant.permission) ?? [],
    };
  }
}
