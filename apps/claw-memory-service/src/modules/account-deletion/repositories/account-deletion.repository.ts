import { or } from '@prisma/orm-postgres/orm-client';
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
      async () => {
        const rows = await this.prisma.orm.public.ContextPackUsage.where({ userId })
          .select('id')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all();
        return rows.map((row) => row.id);
      },
      (ids) =>
        this.prisma.orm.public.ContextPackUsage.where({ userId })
          .where((usage) => usage.id.in(ids))
          .deleteAndCount(),
    );
    const packAttachments = await drainInBatches(
      async () => {
        const rows = await this.prisma.orm.public.ContextPackAttachment.where({
          attachedBy: userId,
        })
          .select('id')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all();
        return rows.map((row) => row.id);
      },
      (ids) =>
        this.prisma.orm.public.ContextPackAttachment.where({ attachedBy: userId })
          .where((attachment) => attachment.id.in(ids))
          .deleteAndCount(),
    );
    const memories = await drainInBatches(
      async () => {
        const rows = await this.prisma.orm.public.MemoryRecord.where({ userId })
          .select('id')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all();
        return rows.map((row) => row.id);
      },
      (ids) =>
        this.prisma.orm.public.MemoryRecord.where({ userId })
          .where((record) => record.id.in(ids))
          .deleteAndCount(),
    );
    const suggestions = await drainInBatches(
      async () => {
        const rows = await this.prisma.orm.public.MemorySuggestion.where({ userId })
          .select('id')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all();
        return rows.map((row) => row.id);
      },
      (ids) =>
        this.prisma.orm.public.MemorySuggestion.where({ userId })
          .where((suggestion) => suggestion.id.in(ids))
          .deleteAndCount(),
    );
    const usages = await drainInBatches(
      async () => {
        const rows = await this.prisma.orm.public.MemoryUsage.where({ userId })
          .select('id')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all();
        return rows.map((row) => row.id);
      },
      (ids) =>
        this.prisma.orm.public.MemoryUsage.where({ userId })
          .where((usage) => usage.id.in(ids))
          .deleteAndCount(),
    );
    const auditLogs = await drainInBatches(
      async () => {
        const rows = await this.prisma.orm.public.MemoryAuditLog.where({ userId })
          .select('id')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all();
        return rows.map((row) => row.id);
      },
      (ids) =>
        this.prisma.orm.public.MemoryAuditLog.where({ userId })
          .where((log) => log.id.in(ids))
          .deleteAndCount(),
    );
    const embeddings = await drainInBatches(
      async () => {
        const rows = await this.prisma.orm.public.WorkspaceObjectEmbedding.where({ userId })
          .select('id')
          .limit(ACCOUNT_DELETION_BATCH_SIZE)
          .all();
        return rows.map((row) => row.id);
      },
      (ids) =>
        this.prisma.orm.public.WorkspaceObjectEmbedding.where({ userId })
          .where((embedding) => embedding.id.in(ids))
          .deleteAndCount(),
    );
    const preferences = await this.prisma.orm.public.MemoryPreference.where({
      userId,
    }).deleteAndCount();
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
    const owned = this.prisma.orm.public.ContextPack.where((pack) =>
      or(pack.userId.eq(userId), pack.ownerUserId.eq(userId)),
    );
    return drainInBatches(
      async () => {
        const rows = await owned.select('id').limit(ACCOUNT_DELETION_PACK_BATCH_SIZE).all();
        return rows.map((row) => row.id);
      },
      async (ids) => {
        await this.prisma.orm.public.ContextPackItem.where((item) =>
          item.contextPackId.in(ids),
        ).deleteAndCount();
        await this.prisma.orm.public.ContextPackVersion.where((version) =>
          version.contextPackId.in(ids),
        ).deleteAndCount();
        await this.prisma.orm.public.ContextPackUsage.where((usage) =>
          usage.contextPackId.in(ids),
        ).deleteAndCount();
        await this.prisma.orm.public.ContextPackAttachment.where((attachment) =>
          attachment.contextPackId.in(ids),
        ).deleteAndCount();
        return owned.where((pack) => pack.id.in(ids)).deleteAndCount();
      },
      ACCOUNT_DELETION_PACK_BATCH_SIZE,
    );
  }
}
