import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type ContextPack, ContextPackScope } from '../../../generated/prisma';
import { sqlTextList } from '../../../common/utilities/sql-param.utility';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ContextPackItem,
  VisibleSession,
} from '../../../infrastructure/database/prisma/visible-columns.types';
import { CONTEXT_PACK_ITEM_COLUMNS } from '../../../infrastructure/database/prisma/constants/visible-columns.constants';
import {
  type AddContextPackItemData,
  type ChatPackOption,
  type ContextPackFilters,
  type ContextPackWithItems,
  type CreateContextPackData,
  type UpdateContextPackData,
  type UpdateContextPackItemData,
} from '../types/context-packs.types';
import type { ContextPackItemEmbeddingHit } from '../types/context-pack-embedding.types';

@Injectable()
export class ContextPacksRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateContextPackData): Promise<ContextPack> {
    return this.insert(this.prisma, data);
  }

  async createWithinLimit(
    data: CreateContextPackData,
    limit: number | null,
  ): Promise<ContextPack | null> {
    return this.prisma.transaction(async (tx) => {
      const lock = tx.raw
        .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`context-pack:${data.userId}`}, 0))::text AS "locked"`
        .returnsRow({ locked: 'pg/text@1' })
        .build();
      await tx.query(lock);
      if (limit === null) return this.insert(tx, data);
      const { total } = await tx.orm.public.ContextPack.where({ userId: data.userId }).aggregate(
        (agg) => ({ total: agg.count() }),
      );
      return total >= limit ? null : this.insert(tx, data);
    });
  }

  /** The user's packs as choices for a chat save: newest first, owner-scoped. */
  async findChatOptions(userId: string, limit: number): Promise<ChatPackOption[]> {
    const rows = await this.prisma.orm.public.ContextPack.where({ userId })
      .select('id', 'name', 'updatedAt')
      .include('items', (items) => items.count())
      .orderBy((pack) => pack.updatedAt.desc())
      .limit(limit)
      .all();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      updatedAt: row.updatedAt,
      itemCount: row.items,
    }));
  }

  async findByUserAndTag(userId: string, tag: string): Promise<ContextPack | null> {
    return this.prisma.orm.public.ContextPack.where({ userId })
      .where((pack, { fns }) => fns.raw`${tag} = ANY(${pack.tags})`.returns('pg/bool@1'))
      .first();
  }

  async findById(id: string): Promise<ContextPackWithItems | null> {
    return this.prisma.orm.public.ContextPack.where({ id })
      .include('items', (items) =>
        items.select(...CONTEXT_PACK_ITEM_COLUMNS).orderBy((item) => item.sortOrder.asc()),
      )
      .first();
  }

  /**
   * Packs one user's chat turn may use: the thread's explicit ids plus every
   * pack whose scope applies everywhere (USER) or to this thread (THREAD).
   * `userId` is in the WHERE clause of every branch — an id belonging to
   * another user never matches, whatever the caller sends.
   */
  async findForChat(
    userId: string,
    packIds: readonly string[],
    threadId: string | undefined,
    now: Date,
    limit: number,
  ): Promise<ContextPackWithItems[]> {
    return this.prisma.orm.public.ContextPack.where({ userId, isEnabled: true })
      .where((pack) => or(pack.pausedUntil.isNull(), pack.pausedUntil.lt(now)))
      .where((pack) =>
        or(
          pack.scope.eq(ContextPackScope.USER),
          ...(packIds.length > 0 ? [pack.id.in([...packIds])] : []),
          ...(threadId !== undefined
            ? [and(pack.scope.eq(ContextPackScope.THREAD), pack.scopeRef.eq(threadId))]
            : []),
        ),
      )
      .include('items', (items) =>
        items
          .select(...CONTEXT_PACK_ITEM_COLUMNS)
          .where({ isEnabled: true })
          .orderBy([
            (item, { fns }) => fns.raw`${item.pinned}`.returns('pg/int4@1').desc(),
            (item) => item.sortOrder.asc(),
          ]),
      )
      .orderBy([
        (pack, { fns }) => fns.raw`${pack.pinned}`.returns('pg/int4@1').desc(),
        (pack) => pack.updatedAt.desc(),
      ])
      .limit(limit)
      .all();
  }

  async findAll(filters: ContextPackFilters, page: number, limit: number): Promise<ContextPack[]> {
    return this.matching(filters)
      .orderBy((pack) => pack.createdAt.desc())
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
  }

  async update(id: string, data: UpdateContextPackData): Promise<ContextPack> {
    return this.prisma.orm.public.ContextPack.where({ id })
      .updateFirst((pack, { fns }) => ({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.scope !== undefined ? { scope: data.scope } : {}),
        ...(data.scopeRef !== undefined ? { scopeRef: data.scopeRef } : {}),
        ...(data.tags !== undefined ? { tags: data.tags } : {}),
        ...(data.visibility !== undefined ? { visibility: data.visibility } : {}),
        ...(data.isEnabled !== undefined ? { isEnabled: data.isEnabled } : {}),
        ...(data.pausedUntil !== undefined ? { pausedUntil: data.pausedUntil } : {}),
        ...(data.pinned !== undefined ? { pinned: data.pinned } : {}),
        ...(data.color !== undefined ? { color: data.color } : {}),
        ...(data.icon !== undefined ? { icon: data.icon } : {}),
        version: fns.add(pack.version, 1),
      }))
      .then((row) => requireRow(row, 'ContextPack'));
  }

  async delete(id: string): Promise<ContextPack> {
    return this.prisma.orm.public.ContextPack.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'ContextPack'));
  }

  async countAll(filters: ContextPackFilters): Promise<number> {
    const { total } = await this.matching(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  async findAttachmentsForScope(
    scope: ContextPackFilters['scope'],
    scopeRef: string,
    limit = 50,
  ): Promise<ContextPack[]> {
    return scope === undefined
      ? []
      : this.prisma.orm.public.ContextPack.where((pack) =>
          pack.attachments.some({ scope, scopeRef, isActive: true }),
        )
          .limit(limit)
          .all();
  }

  /** An item of this pack holding exactly this text, if one exists (chat-save idempotency). */
  async findItemWithContent(
    contextPackId: string,
    content: string,
  ): Promise<ContextPackItem | null> {
    return this.prisma.orm.public.ContextPackItem.where({ contextPackId, content }).first();
  }

  async addItem(data: AddContextPackItemData): Promise<ContextPackItem> {
    return this.prisma.orm.public.ContextPackItem.create({
      contextPackId: data.contextPackId,
      itemType: data.itemType,
      legacyType: data.legacyType,
      content: data.content,
      fileId: data.fileId,
      url: data.url,
      memoryRefId: data.memoryRefId,
      sortOrder: data.sortOrder ?? 0,
      isEnabled: data.isEnabled,
      pinned: data.pinned,
      tokenCountEstimate: data.tokenCountEstimate,
    });
  }

  async updateItem(id: string, data: UpdateContextPackItemData): Promise<ContextPackItem> {
    return this.prisma.orm.public.ContextPackItem.where({ id })
      .updateFirst({
        ...(data.itemType !== undefined ? { itemType: data.itemType } : {}),
        ...(data.content !== undefined ? { content: data.content } : {}),
        ...(data.fileId !== undefined ? { fileId: data.fileId } : {}),
        ...(data.url !== undefined ? { url: data.url } : {}),
        ...(data.memoryRefId !== undefined ? { memoryRefId: data.memoryRefId } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        ...(data.isEnabled !== undefined ? { isEnabled: data.isEnabled } : {}),
        ...(data.pinned !== undefined ? { pinned: data.pinned } : {}),
        ...(data.tokenCountEstimate !== undefined
          ? { tokenCountEstimate: data.tokenCountEstimate }
          : {}),
      })
      .then((row) => requireRow(row, 'ContextPackItem'));
  }

  async removeItem(id: string): Promise<ContextPackItem> {
    return this.prisma.orm.public.ContextPackItem.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'ContextPackItem'));
  }

  async reorderItems(_contextPackId: string, itemIds: string[]): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      for (const [index, id] of itemIds.entries()) {
        requireRow(
          await tx.orm.public.ContextPackItem.where({ id }).updateFirst({ sortOrder: index }),
          'ContextPackItem',
        );
      }
    });
  }

  async upsertItemEmbedding(itemId: string, vector: number[]): Promise<void> {
    const literal = this.toVectorLiteral(vector);
    const plan = this.prisma.raw.sql`
      UPDATE "context_pack_items"
         SET "embedding" = ${literal}::vector, "embedded_at" = NOW()
       WHERE "id" = ${itemId}`
      .affectedCount()
      .build();
    await this.prisma.execute(plan);
  }

  async cosineSearchItems(
    packIds: string[],
    vector: number[],
    topK: number,
  ): Promise<ContextPackItemEmbeddingHit[]> {
    if (packIds.length === 0) {
      return [];
    }
    const literal = this.toVectorLiteral(vector);
    const ids = sqlTextList(packIds);
    const plan = this.prisma.raw.sql`
      SELECT "id" as "itemId",
             "context_pack_id" as "contextPackId",
             1 - ("embedding" <=> ${literal}::vector) as "score"
      FROM "context_pack_items"
      WHERE "is_enabled" = true
        AND "embedding" IS NOT NULL
        AND "context_pack_id" = ANY(${ids})
      ORDER BY "embedding" <=> ${literal}::vector
      LIMIT ${topK}`
      .returnsRow({ itemId: 'pg/text@1', contextPackId: 'pg/text@1', score: 'pg/float8@1' })
      .build();
    return this.prisma.query(plan);
  }

  private async insert(session: VisibleSession, data: CreateContextPackData): Promise<ContextPack> {
    return session.orm.public.ContextPack.create({
      userId: data.userId,
      ownerUserId: data.ownerUserId ?? data.userId,
      name: data.name,
      description: data.description,
      scope: data.scope,
      scopeRef: data.scopeRef,
      legacyScope: data.legacyScope,
      tags: data.tags ?? undefined,
      visibility: data.visibility,
      color: data.color,
      icon: data.icon,
      templateId: data.templateId,
      pinned: data.pinned,
    });
  }

  private toVectorLiteral(vector: number[]): string {
    return `[${vector.map((n) => n.toString()).join(',')}]`;
  }

  /** The owner's packs that pass the list filters; `userId` is always part of it. */
  private matching(filters: ContextPackFilters): PrismaService['orm']['public']['ContextPack'] {
    const { search, scope, scopeRef, visibility } = filters;
    return this.prisma.orm.public.ContextPack.where({ userId: filters.userId })
      .with(
        (query) =>
          search !== undefined &&
          search !== '' &&
          query.where((pack) => pack.name.ilike(containsPattern(search))),
      )
      .with(optionalFilters({ scope, scopeRef, visibility }))
      .with((query) => filters.enabledOnly === true && query.where({ isEnabled: true }));
  }
}
