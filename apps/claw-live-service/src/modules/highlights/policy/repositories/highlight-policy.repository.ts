import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_POLICY_ACTIVE_KEY } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_POLICY_LOCK_KEY } from '../constants/highlight-policy-schema.constants';
import type {
  NewHighlightPolicyVersion,
  StoredHighlightPolicyVersion,
} from '../types/highlight-policy.types';

@Injectable()
export class HighlightPolicyRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActive(): Promise<StoredHighlightPolicyVersion | null> {
    return this.prisma.orm.public.HighlightPolicyVersion.where({
      activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY,
    }).first();
  }

  findVersion(version: number): Promise<StoredHighlightPolicyVersion | null> {
    return this.prisma.orm.public.HighlightPolicyVersion.where({ version }).first();
  }

  /**
   * Inserts version = max + 1 and moves the active key to it. Writers are serialized by an advisory
   * lock; the old holder is cleared first, so the unique `activeKey` never has two owners. Null
   * means the active version is not the one the editor started from.
   */
  createAndActivate(
    input: NewHighlightPolicyVersion,
  ): Promise<StoredHighlightPolicyVersion | null> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${HIGHLIGHT_POLICY_LOCK_KEY}, 0))`
          .affectedCount()
          .build(),
      );
      const active = await tx.orm.public.HighlightPolicyVersion.where({
        activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY,
      }).first();
      const expected = input.expectedActiveVersion;
      if (expected !== null && (active?.version ?? 0) !== expected) return null;
      const latest = await tx.orm.public.HighlightPolicyVersion.aggregate((agg) => ({
        maxVersion: agg.max('version'),
      }));
      await tx.orm.public.HighlightPolicyVersion.where({
        activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY,
      }).updateAndCount({ activeKey: null });
      return tx.orm.public.HighlightPolicyVersion.create({
        version: (latest.maxVersion ?? 0) + 1,
        activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY,
        config: input.config,
        note: input.note,
        createdBy: input.createdBy,
      });
    });
  }
}
