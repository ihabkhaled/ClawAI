import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { OrganizationPolicyData } from '../types/organization-policy.types';
import type { DeviceMatrixRow } from '../types/device-matrix.types';
import {
  type Organization,
  type OrganizationCreateInput,
  type OrganizationMember,
  type OrganizationMemberCreateInput,
  type OrganizationPolicy,
  OrganizationRole,
  type OrganizationUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class OrganizationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: OrganizationCreateInput): Promise<Organization> {
    return this.prisma.orm.public.Organization.create(data);
  }

  /**
   * The organization and its first OWNER in one transaction, so a crash
   * between two statements can never leave an organization nobody administers.
   */
  async createWithOwner(
    data: Omit<OrganizationCreateInput, 'members'>,
    ownerUserId: string,
  ): Promise<Organization> {
    return this.prisma.transaction(async (tx) => {
      const organization = await tx.orm.public.Organization.create(data);
      await tx.orm.public.OrganizationMember.create({
        organizationId: organization.id,
        userId: ownerUserId,
        role: OrganizationRole.OWNER,
      });
      return organization;
    });
  }

  async findById(id: string): Promise<Organization | null> {
    return this.prisma.orm.public.Organization.where({ id }).first();
  }

  async findBySlug(slug: string): Promise<Organization | null> {
    return this.prisma.orm.public.Organization.where({ slug }).first();
  }

  async addMember(data: OrganizationMemberCreateInput): Promise<OrganizationMember> {
    return this.prisma.orm.public.OrganizationMember.create(data);
  }

  async listMembers(organizationId: string): Promise<OrganizationMember[]> {
    return this.prisma.orm.public.OrganizationMember.where({ organizationId })
      .orderBy((member) => member.createdAt.asc())
      .all();
  }

  async findMembershipForUser(
    organizationId: string,
    userId: string,
  ): Promise<OrganizationMember | null> {
    return this.prisma.orm.public.OrganizationMember.where({ organizationId, userId }).first();
  }

  async listOrganizationsForUser(userId: string): Promise<Organization[]> {
    const memberships = await this.prisma.orm.public.OrganizationMember.where({ userId })
      .include('organization')
      .all();
    return memberships.map((m) => m.organization);
  }

  async findPolicy(organizationId: string): Promise<OrganizationPolicy | null> {
    return this.prisma.orm.public.OrganizationPolicy.where({ organizationId }).first();
  }

  /**
   * One policy per organization, created on first write.
   *
   * An upsert rather than create-then-update so an administrator saving a
   * policy for the first time and saving it again take the same path, and so
   * two concurrent saves cannot race into a duplicate row the unique index
   * would then reject.
   */
  async upsertPolicy(
    organizationId: string,
    data: OrganizationPolicyData,
  ): Promise<OrganizationPolicy> {
    return this.prisma.orm.public.OrganizationPolicy.upsert({
      create: { ...data, organizationId },
      update: data,
      conflictOn: ['organizationId'],
    });
  }

  /**
   * The policies of every organization the user belongs to.
   *
   * A user can be in more than one, and the client is given the intersection
   * rather than a choice: belonging to a permissive organization must not
   * loosen what a stricter one imposes.
   */
  async listPoliciesForUser(userId: string): Promise<OrganizationPolicy[]> {
    return this.prisma.orm.public.OrganizationPolicy.where((policy) =>
      policy.organization.some((organization) => organization.members.some({ userId })),
    ).all();
  }

  async updateMetadata(id: string, data: OrganizationUpdateInput): Promise<Organization> {
    return this.prisma.orm.public.Organization.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'Organization'));
  }

  // V2 Stream 07 — device matrix.
  //
  // Joins org -> members -> devices and projects a small row per device
  // so the fleet governance UI can render a table without N+1 queries.
  // Includes a denormalised PENDING capability count via a correlated
  // subquery — small org sizes (~100 devices) keep this <50ms in
  // production.
  async listDevicesForOrganization(organizationId: string): Promise<DeviceMatrixRow[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT
          d."id"            AS "deviceId",
          d."name"          AS "deviceName",
          d."userId"        AS "userId",
          d."os"            AS "os",
          d."platform"      AS "platform",
          d."agentVersion"  AS "agentVersion",
          d."status"::text  AS "status",
          d."lastSeenAt"    AS "lastSeenAt",
          (
            SELECT COUNT(*)::int
            FROM "capability_invocations" ci
            WHERE ci."deviceId" = d."id"
              AND ci."status" = 'PENDING_APPROVAL'
          ) AS "pendingCapabilities"
        FROM "devices" d
        JOIN "organization_members" om ON om."userId" = d."userId"
        WHERE om."organizationId" = ${organizationId}
        ORDER BY d."lastSeenAt" DESC NULLS LAST
      `
        .returnsRow({
          deviceId: 'pg/text@1',
          deviceName: 'pg/text@1',
          userId: 'pg/text@1',
          os: 'pg/text@1',
          platform: 'pg/text@1',
          agentVersion: 'pg/text@1',
          status: 'pg/text@1',
          lastSeenAt: 'pg/timestamp-date@1',
          pendingCapabilities: 'pg/int4@1',
        })
        .build(),
    );
    return rows as DeviceMatrixRow[];
  }
}
