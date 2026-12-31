import { Injectable } from '@nestjs/common';

import type { LivePolicyVersionCreateInput } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LIVE_POLICY_ACTIVE_KEY, LIVE_POLICY_LOCK_KEY } from '../constants/live-policy.constants';
import type { StoredPolicyVersion } from '../types/live-policy-admin.types';

@Injectable()
export class LivePolicyAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listRecent(take: number): Promise<StoredPolicyVersion[]> {
    return this.prisma.orm.public.LivePolicyVersion.orderBy((version) => version.version.desc())
      .limit(take)
      .all();
  }

  findActive(): Promise<StoredPolicyVersion | null> {
    return this.prisma.orm.public.LivePolicyVersion.where({
      activeKey: LIVE_POLICY_ACTIVE_KEY,
    }).first();
  }

  findVersion(version: number): Promise<StoredPolicyVersion | null> {
    return this.prisma.orm.public.LivePolicyVersion.where({ version }).first();
  }

  /**
   * Inserts version = max + 1 and moves the active key to it in one transaction: the old holder is
   * cleared first, so the unique `activeKey` never has two owners and a reader never sees none.
   * With an `expectedActiveVersion`, writes happen one at a time and null (nothing written) means
   * another version became active first.
   */
  createAndActivate(
    config: unknown,
    note: string | null,
    createdBy: string | null,
    expectedActiveVersion: number | null = null,
  ): Promise<StoredPolicyVersion | null> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${LIVE_POLICY_LOCK_KEY}, 0))`
          .affectedCount()
          .build(),
      );
      if (expectedActiveVersion !== null) {
        const active = await tx.orm.public.LivePolicyVersion.where({
          activeKey: LIVE_POLICY_ACTIVE_KEY,
        })
          .select('version')
          .first();
        if (active?.version !== expectedActiveVersion) return null;
      }
      const latest = await tx.orm.public.LivePolicyVersion.aggregate((agg) => ({
        maxVersion: agg.max('version'),
      }));
      await tx.orm.public.LivePolicyVersion.where({
        activeKey: LIVE_POLICY_ACTIVE_KEY,
      }).updateAndCount({ activeKey: null });
      return tx.orm.public.LivePolicyVersion.create({
        version: (latest.maxVersion ?? 0) + 1,
        activeKey: LIVE_POLICY_ACTIVE_KEY,
        config: config as LivePolicyVersionCreateInput['config'],
        note,
        createdBy,
      });
    });
  }
}
