import { or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { AccessPolicy, AccessPolicyCreateInput } from '../../../generated/prisma';

@Injectable()
export class PolicyRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: AccessPolicyCreateInput): Promise<AccessPolicy> {
    return this.prisma.orm.public.AccessPolicy.create(data);
  }

  async upsertByName(name: string, data: AccessPolicyCreateInput): Promise<AccessPolicy> {
    return this.prisma.transaction(async (tx) => {
      const existing = await tx.orm.public.AccessPolicy.where({ name, orgId: null }).first();
      const saved =
        existing === null
          ? await tx.orm.public.AccessPolicy.create(data)
          : requireRow(
              await tx.orm.public.AccessPolicy.where({ id: existing.id }).updateFirst(data),
              'AccessPolicy',
            );
      if (data.targetMatcherJson !== null) return saved;
      // "No matcher" is stored as JSON null, not SQL NULL.
      return requireRow(
        await tx.orm.public.AccessPolicy.where({ id: saved.id }).updateFirst((_, { fns }) => ({
          targetMatcherJson: fns.raw`'null'::jsonb`.returns('pg/jsonb@1'),
        })),
        'AccessPolicy',
      );
    });
  }

  async findActive(): Promise<AccessPolicy[]> {
    return this.prisma.orm.public.AccessPolicy.where({ isActive: true })
      .orderBy([(policy) => policy.priority.desc(), (policy) => policy.createdAt.asc()])
      .all();
  }

  /**
   * Active policies that explicitly target the supplied capability class.
   * Used by CapabilityRiskService.
   *
   * Legacy terminal-command policies (capabilityClass=null) are excluded —
   * those live exclusively in the CommandRiskService path. The capability
   * framework reads only class-tagged rows. See ADR-029.
   */
  async findActiveForCapabilityClass(
    capabilityClass: string,
    orgIds: string[] = [],
  ): Promise<AccessPolicy[]> {
    return this.prisma.orm.public.AccessPolicy.where({
      isActive: true,
      capabilityClass: capabilityClass as never,
    })
      .where((policy) => or(policy.orgId.isNull(), policy.orgId.in(orgIds)))
      .orderBy([(policy) => policy.priority.desc(), (policy) => policy.createdAt.asc()])
      .all();
  }

  /**
   * Resolve the orgs a user is a member of. Used by the risk service to
   * scope policy lookups (Stream 40 RBAC).
   */
  async findOrgIdsForUser(userId: string): Promise<string[]> {
    const memberships = await this.prisma.orm.public.OrganizationMember.where({ userId })
      .select('organizationId')
      .all();
    return memberships.map((m) => m.organizationId);
  }

  async findById(id: string): Promise<AccessPolicy | null> {
    return this.prisma.orm.public.AccessPolicy.where({ id }).first();
  }

  async list(): Promise<AccessPolicy[]> {
    return this.prisma.orm.public.AccessPolicy.orderBy([
      (policy) => policy.priority.desc(),
      (policy) => policy.createdAt.asc(),
    ]).all();
  }

  async setActive(id: string, isActive: boolean): Promise<AccessPolicy> {
    return this.prisma.orm.public.AccessPolicy.where({ id })
      .updateFirst({ isActive })
      .then((row) => requireRow(row, 'AccessPolicy'));
  }

  async deleteById(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.AccessPolicy.where({ id }).deleteFirst(),
      'AccessPolicy',
    );
  }
}
