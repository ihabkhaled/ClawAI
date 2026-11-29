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
    return this.prisma.highlightPolicyVersion.findUnique({
      where: { activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY },
    });
  }

  findVersion(version: number): Promise<StoredHighlightPolicyVersion | null> {
    return this.prisma.highlightPolicyVersion.findUnique({ where: { version } });
  }

  /**
   * Inserts version = max + 1 and moves the active key to it. Writers are serialized by an advisory
   * lock; the old holder is cleared first, so the unique `activeKey` never has two owners. Null
   * means the active version is not the one the editor started from.
   */
  createAndActivate(
    input: NewHighlightPolicyVersion,
  ): Promise<StoredHighlightPolicyVersion | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${HIGHLIGHT_POLICY_LOCK_KEY}, 0))`;
      const active = await tx.highlightPolicyVersion.findUnique({
        where: { activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY },
      });
      const expected = input.expectedActiveVersion;
      if (expected !== null && (active?.version ?? 0) !== expected) return null;
      const latest = await tx.highlightPolicyVersion.aggregate({ _max: { version: true } });
      await tx.highlightPolicyVersion.updateMany({
        where: { activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY },
        data: { activeKey: null },
      });
      return tx.highlightPolicyVersion.create({
        data: {
          version: (latest._max.version ?? 0) + 1,
          activeKey: HIGHLIGHT_POLICY_ACTIVE_KEY,
          config: input.config,
          note: input.note,
          createdBy: input.createdBy,
        },
      });
    });
  }
}
