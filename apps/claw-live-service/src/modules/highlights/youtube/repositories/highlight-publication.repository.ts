import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightPublicationRows } from '../../shared/utilities/highlight-publication-query.utility';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { HIGHLIGHT_PENDING_PUBLICATION_STATUSES } from '../constants/highlight-youtube-upload.constants';
import type {
  HighlightNewPublication,
  HighlightPublicationPatch,
  HighlightPublicationStopScope,
  HighlightStoppableRow,
} from '../types/highlight-publication.types';
import { highlightFalseOnDuplicate } from '../utilities/highlight-unique-violation.utility';

/** A user's uploads as the routes and the port see them. */
@Injectable()
export class HighlightPublicationRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByKey(userId: string, idempotencyKey: string): Promise<HighlightPublicationRow[]> {
    return highlightPublicationRows(
      this.prisma.orm.public.HighlightPublication.where({ userId, idempotencyKey }).orderBy(
        (publication) => publication.createdAt.asc(),
      ),
    );
  }

  /** Owner-scoped, and invisible once its job is being deleted. */
  async findOwned(userId: string, publicationId: string): Promise<HighlightPublicationRow | null> {
    const rows = await highlightPublicationRows(
      this.prisma.orm.public.HighlightPublication.where({ id: publicationId, userId })
        .where((publication) =>
          publication.job.some((job) =>
            and(job.userId.eq(userId), job.status.neq(HighlightJobStatus.DELETING)),
          ),
        )
        .limit(1),
    );
    return rows[0] ?? null;
  }

  async findById(publicationId: string): Promise<HighlightPublicationRow | null> {
    const rows = await highlightPublicationRows(
      this.prisma.orm.public.HighlightPublication.where({ id: publicationId }).limit(1),
    );
    return rows[0] ?? null;
  }

  countOpen(userId: string): Promise<number> {
    return this.prisma.orm.public.HighlightPublication.where({ userId })
      .where((publication) => publication.status.in([...HIGHLIGHT_PENDING_PUBLICATION_STATUSES]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Which of these "rendition:account" keys are already taken. */
  async takenKeys(keys: readonly string[]): Promise<Set<string>> {
    const rows = await this.prisma.orm.public.HighlightPublication.where((publication) =>
      publication.activeKey.in([...keys]),
    )
      .select('activeKey')
      .all();
    return new Set(rows.flatMap((row) => (row.activeKey === null ? [] : [row.activeKey])));
  }

  /** The clips that ever had an upload to this channel, in any status. */
  async clipsWithPublication(clipIds: readonly string[], accountId: string): Promise<Set<string>> {
    const rows = await this.prisma.orm.public.HighlightPublication.where({ accountId })
      .where((publication) => publication.clipId.in([...clipIds]))
      .select('clipId')
      .all();
    return new Set(rows.map((row) => row.clipId));
  }

  /** All or none. False when a unique key (a double submit) refused the write. */
  createAll(rows: readonly HighlightNewPublication[]): Promise<boolean> {
    return this.prisma
      .transaction(async (tx) => {
        for (const data of rows) await tx.orm.public.HighlightPublication.create(data);
        return true;
      })
      .catch(highlightFalseOnDuplicate);
  }

  /**
   * Writes only when the row is exactly as read. The sent bytes are part of the check, so a cancel
   * and the uploader marking the last chunk can never both succeed. False also when the new
   * "rendition:account" key is taken.
   */
  patchUnchanged(row: HighlightStoppableRow, patch: HighlightPublicationPatch): Promise<boolean> {
    return this.prisma.orm.public.HighlightPublication.where({
      id: row.id,
      generation: row.generation,
      status: row.status,
      bytesSent: row.bytesSent,
    })
      .updateAndCount(patch)
      .then((written) => written === 1)
      .catch(highlightFalseOnDuplicate);
  }

  listPending(scope: HighlightPublicationStopScope): Promise<HighlightStoppableRow[]> {
    const rows = this.prisma.orm.public.HighlightPublication.where(scope)
      .where((publication) => publication.status.in([...HIGHLIGHT_PENDING_PUBLICATION_STATUSES]))
      .all();
    return Promise.resolve(rows);
  }
}
