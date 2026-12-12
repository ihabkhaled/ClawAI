import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_PACK_BATCH_SIZE,
} from '../constants/account-deletion.constants';
import { type AccountDeletionCounts } from '../types/account-deletion.types';
import { drainInBatches } from '../utilities/drain-in-batches.utility';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Hard-deletes every row the memory service holds for one user: memories (with their
   * embeddings), suggestions, retrieval usage, the audit log, preferences, context packs with
   * their items, versions, usages and attachments, and workspace-object embeddings. Every
   * lookup and every delete carries the user id from the event and nothing else. Work goes in
   * bounded batches, children before parents; a second run finds nothing and returns zeros.
   */
  async deleteAllForUser(userId: string): Promise<AccountDeletionCounts> {
    const packs = await this.deletePacks(userId);
    const packUsages = await drainInBatches(
      () =>
        this.prisma.contextPackUsage
          .findMany({ where: { userId }, select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE })
          .then((rows) => rows.map((row) => row.id)),
      (ids) => this.prisma.contextPackUsage.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const packAttachments = await drainInBatches(
      () =>
        this.prisma.contextPackAttachment
          .findMany({
            where: { attachedBy: userId },
            select: { id: true },
            take: ACCOUNT_DELETION_BATCH_SIZE,
          })
          .then((rows) => rows.map((row) => row.id)),
      (ids) =>
        this.prisma.contextPackAttachment.deleteMany({
          where: { id: { in: ids }, attachedBy: userId },
        }),
    );
    const memories = await drainInBatches(
      () =>
        this.prisma.memoryRecord
          .findMany({ where: { userId }, select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE })
          .then((rows) => rows.map((row) => row.id)),
      (ids) => this.prisma.memoryRecord.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const suggestions = await drainInBatches(
      () =>
        this.prisma.memorySuggestion
          .findMany({ where: { userId }, select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE })
          .then((rows) => rows.map((row) => row.id)),
      (ids) => this.prisma.memorySuggestion.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const usages = await drainInBatches(
      () =>
        this.prisma.memoryUsage
          .findMany({ where: { userId }, select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE })
          .then((rows) => rows.map((row) => row.id)),
      (ids) => this.prisma.memoryUsage.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const auditLogs = await drainInBatches(
      () =>
        this.prisma.memoryAuditLog
          .findMany({ where: { userId }, select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE })
          .then((rows) => rows.map((row) => row.id)),
      (ids) => this.prisma.memoryAuditLog.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const embeddings = await drainInBatches(
      () =>
        this.prisma.workspaceObjectEmbedding
          .findMany({ where: { userId }, select: { id: true }, take: ACCOUNT_DELETION_BATCH_SIZE })
          .then((rows) => rows.map((row) => row.id)),
      (ids) =>
        this.prisma.workspaceObjectEmbedding.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    const preferences = (await this.prisma.memoryPreference.deleteMany({ where: { userId } }))
      .count;
    return {
      memories,
      suggestions,
      usages,
      auditLogs,
      preferences,
      packs,
      packUsages,
      packAttachments,
      embeddings,
    };
  }

  /** Packs the service treats as the user's (author or owner), children first, in small batches. */
  private async deletePacks(userId: string): Promise<number> {
    const owned = { OR: [{ userId }, { ownerUserId: userId }] };
    return drainInBatches(
      () =>
        this.prisma.contextPack
          .findMany({
            where: owned,
            select: { id: true },
            take: ACCOUNT_DELETION_PACK_BATCH_SIZE,
          })
          .then((rows) => rows.map((row) => row.id)),
      async (ids) => {
        const where = { contextPackId: { in: ids } };
        await this.prisma.contextPackItem.deleteMany({ where });
        await this.prisma.contextPackVersion.deleteMany({ where });
        await this.prisma.contextPackUsage.deleteMany({ where });
        await this.prisma.contextPackAttachment.deleteMany({ where });
        return this.prisma.contextPack.deleteMany({ where: { id: { in: ids }, ...owned } });
      },
      ACCOUNT_DELETION_PACK_BATCH_SIZE,
    );
  }
}
