import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { OrganizationRole, type Prisma } from '../../../generated/prisma';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ORGANIZATION_DEPARTURE_ABSENT,
  ORGANIZATION_LONGEST_STANDING,
} from '../constants/account-deletion.constants';
import type { OrganizationDeparture } from '../types/account-deletion.types';

/**
 * A deleted user leaves every organization they belong to. If they were the only OWNER, the
 * longest-standing ADMIN (else MEMBER) becomes OWNER in the SAME transaction that removes them; an
 * organization with nobody left is deleted with its policy, members, access policies and the
 * organization reference on devices. The organization row is locked for the transaction, so two
 * deletions in one organization, or one event delivered twice at once, run one after the other and
 * the second finds a state that is already settled.
 */
@Injectable()
export class OrganizationHandoverRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One batch of the organizations the user still belongs to. A finished user returns nothing. */
  async takeOrganizationIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.organizationMember.findMany({
      where: { userId },
      select: { organizationId: true },
      orderBy: { id: 'asc' },
      take: ACCOUNT_DELETION_BATCH_SIZE,
    });
    return rows.map((row) => row.organizationId);
  }

  async leave(organizationId: string, userId: string): Promise<OrganizationDeparture> {
    return this.prisma.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "organizations" WHERE "id" = ${organizationId} FOR UPDATE
      `;
      if (locked.length === 0) return ORGANIZATION_DEPARTURE_ABSENT;

      const membership = await transaction.organizationMember.findUnique({
        where: { organizationId_userId: { organizationId, userId } },
        select: { id: true, role: true },
      });
      if (membership === null) return ORGANIZATION_DEPARTURE_ABSENT;

      const others = { organizationId, userId: { not: userId } };
      const anyoneLeft = await transaction.organizationMember.findFirst({
        where: others,
        select: { id: true },
      });
      if (anyoneLeft === null) return this.deleteOrganization(transaction, organizationId);

      let promoted = false;
      if (membership.role === OrganizationRole.OWNER) {
        const coOwner = await transaction.organizationMember.findFirst({
          where: { ...others, role: OrganizationRole.OWNER },
          select: { id: true },
        });
        if (coOwner === null) {
          // Nothing has been written yet, so a refusal here leaves the organization untouched.
          if (!(await this.promoteSuccessor(transaction, organizationId, others))) {
            return { outcome: 'conflict', policies: 0 };
          }
          promoted = true;
        }
      }
      await transaction.organizationMember.deleteMany({ where: { id: membership.id } });
      return { outcome: promoted ? 'promoted' : 'left', policies: 0 };
    });
  }

  /** ADMIN before MEMBER, then the earliest membership. False if nobody could be made OWNER. */
  private async promoteSuccessor(
    transaction: Prisma.TransactionClient,
    organizationId: string,
    others: { organizationId: string; userId: { not: string } },
  ): Promise<boolean> {
    const successor =
      (await this.firstWithRole(transaction, others, OrganizationRole.ADMIN)) ??
      (await this.firstWithRole(transaction, others, OrganizationRole.MEMBER));
    if (successor === null) return false;
    const promoted = await transaction.organizationMember.updateMany({
      where: { id: successor.id, organizationId, role: { not: OrganizationRole.OWNER } },
      data: { role: OrganizationRole.OWNER },
    });
    return promoted.count === 1;
  }

  private async firstWithRole(
    transaction: Prisma.TransactionClient,
    others: { organizationId: string; userId: { not: string } },
    role: OrganizationRole,
  ): Promise<{ id: string } | null> {
    return transaction.organizationMember.findFirst({
      where: { ...others, role },
      select: { id: true },
      orderBy: ORGANIZATION_LONGEST_STANDING,
    });
  }

  private async deleteOrganization(
    transaction: Prisma.TransactionClient,
    organizationId: string,
  ): Promise<OrganizationDeparture> {
    const policies = await transaction.accessPolicy.deleteMany({
      where: { orgId: organizationId },
    });
    await transaction.device.updateMany({
      where: { orgId: organizationId },
      data: { orgId: null },
    });
    await transaction.organization.deleteMany({ where: { id: organizationId } });
    return { outcome: 'deleted', policies: policies.count };
  }
}
