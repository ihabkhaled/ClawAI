import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PublicationStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { sqlTag } from '../../../infrastructure/database/prisma/constants/sql.constants';
import {
  nullableBoolean,
  nullableText,
  timestampParam,
} from '../../../infrastructure/database/prisma/sql.utility';
import { OWNER_LIST_REVISION_WINDOW } from '../constants/publication-owner-list.constants';
import {
  PUBLISHABLE_REVIEW_STATUSES,
  PUBLISHABLE_REVISION_WHERE,
} from '../constants/publication-publish.constants';
import { UNTITLED_PUBLICATION_TITLE } from '../constants/publication-title.constants';
import type {
  GenerationStateUpdate,
  OwnerPageFilter,
  OwnerPageItem,
  UnresolvedGeneration,
} from '../types/owner-publication-page.types';
import {
  canOwnerDelete,
  canOwnerPublish,
  deriveOwnerPageFailure,
  deriveOwnerPageStatus,
} from '../utilities/owner-page-status.utility';
import {
  buildOwnerPageCountQuery,
  buildOwnerPageIdsQuery,
} from '../utilities/owner-page-sql.utility';
import { pickOwnerListTitle } from '../utilities/owner-list-title.utility';
import {
  isPlaceholderTitle,
  resolvePublicationTitle,
} from '../utilities/publication-readable-title.utility';

/** Reads for `GET thread-publications/mine/page` (ADR-205). Every query is scoped to the owner. */
@Injectable()
export class PublicationOwnerPageRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The ids of one page and the total, from two SQL queries over the same filter. */
  async findPageIds(
    filter: OwnerPageFilter,
    limit: number,
    offset: number,
  ): Promise<{ ids: string[]; total: number }> {
    const [rows, counts] = await Promise.all([
      this.prisma.query(buildOwnerPageIdsQuery(filter, limit, offset)),
      this.prisma.query(buildOwnerPageCountQuery(filter)),
    ]);
    return { ids: rows.map((row) => row.id), total: counts[0]?.total ?? 0 };
  }

  /**
   * The rows of a page, in the order of `ids`, with title, state and the publish/delete answers.
   * Three queries for the whole page (rows with a revision window, publishable revisions,
   * placeholder titles), never one per row.
   */
  async hydrate(ownerId: string, ids: readonly string[]): Promise<OwnerPageItem[]> {
    if (ids.length === 0) return [];
    const [rows, publishable] = await Promise.all([
      this.prisma.orm.public.ThreadPublication.where({ ownerId })
        .where((publication) => publication.id.in([...ids]))
        .select(
          'id',
          'status',
          'slug',
          'createdAt',
          'updatedAt',
          'publishedAt',
          'generationJobId',
          'generationState',
          'generationFailureCode',
          'generationFailureStep',
          'generationFailureRetryable',
        )
        .include('revisions', (revisions) =>
          revisions
            .select('title', 'reviewStatus', 'safetyStatus', 'indexEligible')
            .orderBy((revision) => revision.revision.desc())
            .limit(OWNER_LIST_REVISION_WINDOW),
        )
        .all(),
      this.prisma.orm.public.ThreadPublicationRevision.where(PUBLISHABLE_REVISION_WHERE)
        .where((revision) =>
          and(
            revision.publicationId.in([...ids]),
            revision.reviewStatus.in(PUBLISHABLE_REVIEW_STATUSES),
          ),
        )
        .select('publicationId')
        .orderBy((revision) => revision.publicationId.asc())
        .distinctOn('publicationId')
        .all(),
    ]);
    const hasPublishable = new Set(publishable.map((row) => row.publicationId));
    const derived = await this.derivedTitles(
      rows.flatMap((row) => {
        const { title } = pickOwnerListTitle(row.revisions);
        return title !== null && isPlaceholderTitle(title) ? [row.id] : [];
      }),
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      if (!row) return [];
      const shown = pickOwnerListTitle(row.revisions).title;
      return [
        {
          id: row.id,
          title: derived.get(row.id) ?? shown,
          // Only a live article has a public link; a draft's slug is not an address anyone can open.
          slug: row.status === PublicationStatus.PUBLISHED ? row.slug : null,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          status: deriveOwnerPageStatus(row),
          publishedAt: row.publishedAt,
          failure: deriveOwnerPageFailure({
            status: row.status,
            generationState: row.generationState,
            generationFailureCode: row.generationFailureCode,
            generationFailureStep: row.generationFailureStep,
            generationFailureRetryable: row.generationFailureRetryable,
          }),
          canPublish: canOwnerPublish(row.status, hasPublishable.has(row.id)),
          canDelete: canOwnerDelete(row, row.generationJobId !== null),
          publicationStatus: row.status,
        },
      ];
    });
  }

  /** Rows still showing the placeholder title get the title derived from their article. */
  private async derivedTitles(ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.orm.public.ThreadPublicationRevision.where((revision) =>
      and(revision.publicationId.in([...ids]), revision.title.eq(UNTITLED_PUBLICATION_TITLE)),
    )
      .select('publicationId', 'title', 'content')
      .orderBy([(revision) => revision.publicationId.asc(), (revision) => revision.revision.desc()])
      .distinctOn('publicationId')
      .all();
    return new Map(
      rows.map((row) => [row.publicationId, resolvePublicationTitle(row.title, row.content)]),
    );
  }

  /**
   * The owner's DRAFTs whose job state is unknown, or still GENERATING and last read before
   * `staleBefore`. Bounded by `limit`; oldest check first so every row is reached.
   */
  findUnresolved(
    ownerId: string,
    staleBefore: Date,
    limit: number,
  ): Promise<UnresolvedGeneration[]> {
    const plan = sqlTag`
      SELECT p."id" AS "id", p."generation_job_id" AS "generationJobId"
      FROM "thread_publications" p
      WHERE p."owner_id" = ${ownerId}
        AND p."status" = 'DRAFT'
        AND p."generation_job_id" IS NOT NULL
        AND (
          p."generation_state" IS NULL
          OR (
            p."generation_state" = 'GENERATING'
            AND (p."generation_state_checked_at" IS NULL OR p."generation_state_checked_at" < ${timestampParam(staleBefore)})
          )
        )
      ORDER BY p."generation_state_checked_at" ASC NULLS FIRST, p."created_at" DESC
      LIMIT ${limit}`
      .returnsRow({ id: 'pg/text@1', generationJobId: 'pg/text@1' })
      .build();
    return Promise.resolve(this.prisma.query(plan));
  }

  /**
   * Stores what the job really is. Guarded by the job id, so a retry that re-pointed the
   * publication meanwhile is not overwritten by the read of the old job. Raw SQL on purpose: this
   * is bookkeeping and must not move `updated_at`, which the owner sees.
   */
  async recordState(
    publicationId: string,
    jobId: string,
    update: GenerationStateUpdate,
  ): Promise<boolean> {
    const plan = sqlTag`
      UPDATE "thread_publications"
      SET "generation_state" = ${update.state}::"PublicationGenerationState",
          "generation_failure_code" = ${nullableText(update.failureCode)},
          "generation_failure_step" = ${nullableText(update.failureStep)},
          "generation_failure_retryable" = ${nullableBoolean(update.failureRetryable)},
          "generation_state_checked_at" = NOW()
      WHERE "id" = ${publicationId}
        AND "generation_job_id" = ${jobId}
        AND "status" = 'DRAFT'`
      .affectedCount()
      .build();
    const { affectedRows } = await this.prisma.execute(plan);
    return affectedRows === 1;
  }
}
