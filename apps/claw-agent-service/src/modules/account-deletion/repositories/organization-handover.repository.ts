import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { OrganizationRole } from '../../../generated/prisma';
import type { PrismaModels, PrismaSession } from '../../../generated/prisma/client';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ORGANIZATION_DEPARTURE_ABSENT,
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
    const rows = await this.prisma.orm.public.OrganizationMember.where({ userId })
      .select('organizationId')
      .orderBy((member) => member.id.asc())
      .limit(ACCOUNT_DELETION_BATCH_SIZE)
      .all();
    return rows.map((row) => row.organizationId);
  }

  async leave(organizationId: string, userId: string): Promise<OrganizationDeparture> {
    return this.prisma.transaction(async (transaction) => {
      const locked = await transaction.query(
        transaction.raw
          .sql`SELECT "id" FROM "organizations" WHERE "id" = ${organizationId} FOR UPDATE`
          .returnsRow({ id: 'pg/text@1' })
          .build(),
      );
      if (locked.length === 0) return ORGANIZATION_DEPARTURE_ABSENT;

      const membership = await transaction.orm.public.OrganizationMember.where({
        organizationId,
        userId,
      })
        .select('id', 'role')
        .first();
      if (membership === null) return ORGANIZATION_DEPARTURE_ABSENT;

      const anyoneLeft = await this.others(transaction, organizationId, userId)
        .select('id')
        .first();
      if (anyoneLeft === null) return this.deleteOrganization(transaction, organizationId);

      let promoted = false;
      if (membership.role === OrganizationRole.OWNER) {
        const coOwner = await this.others(transaction, organizationId, userId)
          .where({ role: OrganizationRole.OWNER })
          .select('id')
          .first();
        if (coOwner === null) {
          // Nothing has been written yet, so a refusal here leaves the organization untouched.
          if (!(await this.promoteSuccessor(transaction, organizationId, userId))) {
            return { outcome: 'conflict', policies: 0 };
          }
          promoted = true;
        }
      }
      await transaction.orm.public.OrganizationMember.where({ id: membership.id }).deleteAndCount();
      return { outcome: promoted ? 'promoted' : 'left', policies: 0 };
    });
  }

  /** Every membership of the organization except the departing user's. */
  private others(
    transaction: PrismaSession,
    organizationId: string,
    userId: string,
  ): PrismaModels['OrganizationMember'] {
    return transaction.orm.public.OrganizationMember.where({ organizationId }).where((member) =>
      member.userId.neq(userId),
    );
  }

  /** ADMIN before MEMBER, then the earliest membership. False if nobody could be made OWNER. */
  private async promoteSuccessor(
    transaction: PrismaSession,
    organizationId: string,
    userId: string,
  ): Promise<boolean> {
    const successor =
      (await this.firstWithRole(transaction, organizationId, userId, OrganizationRole.ADMIN)) ??
      (await this.firstWithRole(transaction, organizationId, userId, OrganizationRole.MEMBER));
    if (successor === null) return false;
    const promoted = await transaction.orm.public.OrganizationMember.where({
      id: successor.id,
      organizationId,
    })
      .where((member) => member.role.neq(OrganizationRole.OWNER))
      .updateAndCount({ role: OrganizationRole.OWNER });
    return promoted === 1;
  }

  /** Longest-standing first; the id breaks a tie so every replica picks the same person. */
  private async firstWithRole(
    transaction: PrismaSession,
    organizationId: string,
    userId: string,
    role: OrganizationRole,
  ): Promise<{ id: string } | null> {
    return this.others(transaction, organizationId, userId)
      .where({ role })
      .select('id')
      .orderBy([(member) => member.createdAt.asc(), (member) => member.id.asc()])
      .first();
  }

  private async deleteOrganization(
    transaction: PrismaSession,
    organizationId: string,
  ): Promise<OrganizationDeparture> {
    const policies = await transaction.orm.public.AccessPolicy.where({
      orgId: organizationId,
    }).deleteAndCount();
    await transaction.orm.public.Device.where({ orgId: organizationId }).updateAndCount({
      orgId: null,
    });
    await transaction.orm.public.Organization.where({ id: organizationId }).deleteAndCount();
    return { outcome: 'deleted', policies };
  }
}
