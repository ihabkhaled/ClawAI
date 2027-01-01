import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { param } from '@prisma/orm-postgres/runtime';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { MemoryType } from '../../../generated/prisma';
import { containsPattern } from '../../../common/utilities/like-pattern.utility';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  MemoryRecord,
  VisibleSession,
} from '../../../infrastructure/database/prisma/visible-columns.types';
import {
  type CreateMemoryData,
  type MemoryFilters,
  type UpdateMemoryData,
} from '../types/memory.types';
import type {
  MemoryEmbeddingSearchResult,
  ScopedRetrievalFilter,
} from '../types/memory-embedding.types';

@Injectable()
export class MemoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateMemoryData): Promise<MemoryRecord> {
    return this.insert(this.prisma, data);
  }

  async createWithinLimit(
    data: CreateMemoryData,
    limit: number | null,
  ): Promise<MemoryRecord | null> {
    return this.prisma.transaction(async (tx) => {
      const lock = tx.raw
        .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`memory:${data.userId}`}, 0))::text AS "locked"`
        .returnsRow({ locked: 'pg/text@1' })
        .build();
      await tx.query(lock);
      if (limit === null) return this.insert(tx, data);
      const { total } = await tx.orm.public.MemoryRecord.where({ userId: data.userId }).aggregate(
        (agg) => ({ total: agg.count() }),
      );
      return total >= limit ? null : this.insert(tx, data);
    });
  }

  /** The memory a given chat message already saved for this user, if any. */
  async findBySourceMessage(userId: string, sourceMessageId: string): Promise<MemoryRecord | null> {
    return this.prisma.orm.public.MemoryRecord.where({ userId, sourceMessageId }).first();
  }

  async findById(id: string): Promise<MemoryRecord | null> {
    return this.prisma.orm.public.MemoryRecord.where({ id }).first();
  }

  async findAll(filters: MemoryFilters, page: number, limit: number): Promise<MemoryRecord[]> {
    const matching = this.matching(filters);
    const ordered = ((): typeof matching => {
      switch (filters.sort) {
        case 'oldest':
          return matching.orderBy((r) => r.createdAt.asc());
        case 'most_used':
          return matching.orderBy([(r) => r.useCount.desc(), (r) => r.lastUsedAt.desc()]);
        case 'lowest_confidence':
          return matching.orderBy([(r) => r.confidence.asc(), (r) => r.createdAt.desc()]);
        case 'expiring_soon':
          return matching.orderBy([(r) => r.expiresAt.asc(), (r) => r.createdAt.desc()]);
        case 'newest':
        default:
          return matching.orderBy((r) => r.createdAt.desc());
      }
    })();
    return ordered
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
  }

  async update(id: string, data: UpdateMemoryData): Promise<MemoryRecord> {
    return this.prisma.orm.public.MemoryRecord.where({ id })
      .updateFirst({
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.content !== undefined ? { content: data.content } : {}),
        ...(data.isEnabled !== undefined ? { isEnabled: data.isEnabled } : {}),
        ...(data.scope !== undefined ? { scope: data.scope } : {}),
        ...(data.scopeRef !== undefined ? { scopeRef: data.scopeRef } : {}),
        ...(data.tags !== undefined ? { tags: data.tags } : {}),
        ...(data.category !== undefined ? { category: data.category } : {}),
        ...(data.priority !== undefined ? { priority: data.priority } : {}),
        ...(data.retentionPolicy !== undefined ? { retentionPolicy: data.retentionPolicy } : {}),
        ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
        ...(data.sensitivity !== undefined ? { sensitivity: data.sensitivity } : {}),
        ...(data.pinned !== undefined ? { pinned: data.pinned } : {}),
        ...(data.pausedUntil !== undefined ? { pausedUntil: data.pausedUntil } : {}),
      })
      .then((row) => requireRow(row, 'MemoryRecord'));
  }

  async delete(id: string): Promise<MemoryRecord> {
    return this.prisma.orm.public.MemoryRecord.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'MemoryRecord'));
  }

  async findEnabledByUserId(userId: string, limit: number): Promise<MemoryRecord[]> {
    return this.prisma.orm.public.MemoryRecord.where({ userId, isEnabled: true })
      .where((record) => or(record.pausedUntil.isNull(), record.pausedUntil.lt(new Date())))
      .orderBy([
        (record, { fns }) => fns.raw`${record.pinned}`.returns('pg/int4@1').desc(),
        (record) => record.updatedAt.desc(),
      ])
      .limit(limit)
      .all();
  }

  async findLearnedPreferences(
    userId: string,
    actionKindFilter: string | undefined,
    limit: number,
  ): Promise<MemoryRecord[]> {
    return this.prisma.orm.public.MemoryRecord.where({
      userId,
      isEnabled: true,
      type: MemoryType.PREFERENCE,
    })
      .with(
        (query) =>
          actionKindFilter !== undefined &&
          actionKindFilter.length > 0 &&
          query.where((record) => record.content.ilike(containsPattern(actionKindFilter))),
      )
      .orderBy((record) => record.updatedAt.desc())
      .limit(limit)
      .all();
  }

  async existsSimilar(userId: string, type: MemoryType, content: string): Promise<boolean> {
    const existing = await this.prisma.orm.public.MemoryRecord.where({ userId, type })
      .where((record) => record.content.ilike(containsPattern(content.slice(0, 100))))
      .first();
    return existing !== null;
  }

  /** Whether this user already has a memory whose content is exactly one of `contents` (any type, scope or state). */
  async existsByExactContent(userId: string, ...contents: string[]): Promise<boolean> {
    const existing = await this.prisma.orm.public.MemoryRecord.where({ userId })
      .where((record) => record.content.in(contents))
      .select('id')
      .first();
    return existing !== null;
  }

  async findExpired(now: Date, limit: number): Promise<MemoryRecord[]> {
    return this.prisma.orm.public.MemoryRecord.where({ isEnabled: true })
      .where((record) => record.expiresAt.lt(now))
      .limit(limit)
      .all();
  }

  async incrementUseCount(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.MemoryRecord.where({ id }).updateFirst((record, { fns }) => ({
        useCount: fns.add(record.useCount, 1),
        lastUsedAt: new Date(),
      })),
      'MemoryRecord',
    );
  }

  async countAll(filters: MemoryFilters): Promise<number> {
    const { total } = await this.matching(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  async findByUserScopeForRetrieval(
    userId: string,
    threadId: string | undefined,
    workspaceId: string | undefined,
    projectId: string | undefined,
    limit: number,
  ): Promise<MemoryRecord[]> {
    const now = new Date();
    return (
      this.prisma.orm.public.MemoryRecord.where({ userId, isEnabled: true })
        .where((r) =>
          or(
            r.scope.eq('USER'),
            ...(threadId !== undefined ? [and(r.scope.eq('THREAD'), r.scopeRef.eq(threadId))] : []),
            ...(workspaceId !== undefined
              ? [and(r.scope.eq('WORKSPACE'), r.scopeRef.eq(workspaceId))]
              : []),
            ...(projectId !== undefined
              ? [and(r.scope.eq('PROJECT'), r.scopeRef.eq(projectId))]
              : []),
          ),
        )
        .where((r) => or(r.pausedUntil.isNull(), r.pausedUntil.lt(now)))
        .where((r) => or(r.expiresAt.isNull(), r.expiresAt.gt(now)))
        // A boolean has no order methods; the int codec only gives it `.desc()`, the SQL is the column.
        .orderBy([
          (r, { fns }) => fns.raw`${r.pinned}`.returns('pg/int4@1').desc(),
          (r) => r.priority.desc(),
          (r) => r.updatedAt.desc(),
        ])
        .limit(limit)
        .all()
    );
  }

  async upsertEmbedding(memoryId: string, vector: number[]): Promise<void> {
    const literal = this.toVectorLiteral(vector);
    const plan = this.prisma.raw.sql`
      UPDATE "memory_records"
         SET "embedding" = ${literal}::vector, "embedded_at" = NOW()
       WHERE "id" = ${memoryId}`
      .affectedCount()
      .build();
    await this.prisma.execute(plan);
  }

  async cosineSearch(
    filter: ScopedRetrievalFilter,
    vector: number[],
    topK: number,
  ): Promise<MemoryEmbeddingSearchResult[]> {
    const literal = this.toVectorLiteral(vector);
    // A scope with no reference is NULL, and `"scope_ref" = NULL` matches no row.
    const text = { codecId: 'pg/text@1' } as const;
    const thread = param(filter.threadId ?? null, text);
    const workspace = param(filter.workspaceId ?? null, text);
    const project = param(filter.projectId ?? null, text);
    const plan = this.prisma.raw.sql`
      SELECT "id" as "memoryId",
             1 - ("embedding" <=> ${literal}::vector) as "score"
      FROM "memory_records"
      WHERE "user_id" = ${filter.userId}
        AND "is_enabled" = true
        AND "embedding" IS NOT NULL
        AND ("paused_until" IS NULL OR "paused_until" < NOW())
        AND ("expires_at" IS NULL OR "expires_at" > NOW())
        AND ("scope" = 'USER'
          OR ("scope" = 'THREAD' AND "scope_ref" = ${thread})
          OR ("scope" = 'WORKSPACE' AND "scope_ref" = ${workspace})
          OR ("scope" = 'PROJECT' AND "scope_ref" = ${project}))
      ORDER BY "embedding" <=> ${literal}::vector
      LIMIT ${topK}`
      .returnsRow({ memoryId: 'pg/text@1', score: 'pg/float8@1' })
      .build();
    return this.prisma.query(plan);
  }

  private async insert(session: VisibleSession, data: CreateMemoryData): Promise<MemoryRecord> {
    return session.orm.public.MemoryRecord.create({
      userId: data.userId,
      type: data.type,
      content: data.content,
      sourceThreadId: data.sourceThreadId,
      sourceMessageId: data.sourceMessageId,
      scope: data.scope,
      scopeRef: data.scopeRef,
      tags: data.tags ?? undefined,
      category: data.category,
      priority: data.priority,
      confidence: data.confidence,
      source: data.source,
      sensitivity: data.sensitivity,
      textOrigin: data.textOrigin,
      retentionPolicy: data.retentionPolicy,
      expiresAt: data.expiresAt,
      pinned: data.pinned,
      provenanceJson:
        data.provenanceJson === undefined ? undefined : (data.provenanceJson as InputJsonValue),
    });
  }

  private toVectorLiteral(vector: number[]): string {
    return `[${vector.map((n) => n.toString()).join(',')}]`;
  }

  /** The owner's rows that pass the list filters; `userId` is always part of it. */
  private matching(filters: MemoryFilters): PrismaService['orm']['public']['MemoryRecord'] {
    const { type, isEnabled, scope, scopeRef, source, sensitivity, category, tag, search } =
      filters;
    return this.prisma.orm.public.MemoryRecord.where({ userId: filters.userId })
      .with(optionalFilters({ type, isEnabled, scope, scopeRef, source, sensitivity, category }))
      .with((query) => filters.pinnedOnly === true && query.where({ pinned: true }))
      .with(
        (query) =>
          tag !== undefined &&
          query.where((r, { fns }) => fns.raw`${tag} = ANY(${r.tags})`.returns('pg/bool@1')),
      )
      .with(
        (query) =>
          search !== undefined &&
          search !== '' &&
          query.where((r) => r.content.ilike(containsPattern(search))),
      );
  }
}
