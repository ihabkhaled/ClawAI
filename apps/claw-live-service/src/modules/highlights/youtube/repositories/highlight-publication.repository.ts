import { Injectable } from '@nestjs/common';

import { HighlightJobStatus, type Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_PUBLICATION_INCLUDE } from '../../shared/constants/highlight-publication.constants';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { HIGHLIGHT_PENDING_PUBLICATION_STATUSES } from '../constants/highlight-youtube-upload.constants';
import type {
  HighlightNewPublication,
  HighlightPublicationPatch,
  HighlightStoppableRow,
} from '../types/highlight-publication.types';
import { highlightFalseOnDuplicate } from '../utilities/highlight-unique-violation.utility';

/** A user's uploads as the routes and the port see them. */
@Injectable()
export class HighlightPublicationRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByKey(userId: string, idempotencyKey: string): Promise<HighlightPublicationRow[]> {
    return this.prisma.highlightPublication.findMany({
      where: { userId, idempotencyKey },
      orderBy: { createdAt: 'asc' },
      include: HIGHLIGHT_PUBLICATION_INCLUDE,
    });
  }

  /** Owner-scoped, and invisible once its job is being deleted. */
  findOwned(userId: string, publicationId: string): Promise<HighlightPublicationRow | null> {
    return this.prisma.highlightPublication.findFirst({
      where: {
        id: publicationId,
        userId,
        job: { userId, status: { not: HighlightJobStatus.DELETING } },
      },
      include: HIGHLIGHT_PUBLICATION_INCLUDE,
    });
  }

  findById(publicationId: string): Promise<HighlightPublicationRow | null> {
    return this.prisma.highlightPublication.findUnique({
      where: { id: publicationId },
      include: HIGHLIGHT_PUBLICATION_INCLUDE,
    });
  }

  countOpen(userId: string): Promise<number> {
    return this.prisma.highlightPublication.count({
      where: { userId, status: { in: [...HIGHLIGHT_PENDING_PUBLICATION_STATUSES] } },
    });
  }

  /** Which of these "rendition:account" keys are already taken. */
  async takenKeys(keys: readonly string[]): Promise<Set<string>> {
    const rows = await this.prisma.highlightPublication.findMany({
      where: { activeKey: { in: [...keys] } },
      select: { activeKey: true },
    });
    return new Set(rows.flatMap((row) => (row.activeKey === null ? [] : [row.activeKey])));
  }

  /** The clips that ever had an upload to this channel, in any status. */
  async clipsWithPublication(clipIds: readonly string[], accountId: string): Promise<Set<string>> {
    const rows = await this.prisma.highlightPublication.findMany({
      where: { clipId: { in: [...clipIds] }, accountId },
      select: { clipId: true },
    });
    return new Set(rows.map((row) => row.clipId));
  }

  /** All or none. False when a unique key (a double submit) refused the write. */
  createAll(rows: readonly HighlightNewPublication[]): Promise<boolean> {
    return this.prisma
      .$transaction(rows.map((data) => this.prisma.highlightPublication.create({ data })))
      .then(() => true)
      .catch(highlightFalseOnDuplicate);
  }

  /**
   * Writes only when the row is exactly as read. The sent bytes are part of the check, so a cancel
   * and the uploader marking the last chunk can never both succeed. False also when the new
   * "rendition:account" key is taken.
   */
  patchUnchanged(row: HighlightStoppableRow, patch: HighlightPublicationPatch): Promise<boolean> {
    return this.prisma.highlightPublication
      .updateMany({
        where: {
          id: row.id,
          generation: row.generation,
          status: row.status,
          bytesSent: row.bytesSent,
        },
        data: patch,
      })
      .then((written) => written.count === 1)
      .catch(highlightFalseOnDuplicate);
  }

  listPending(scope: Prisma.HighlightPublicationWhereInput): Promise<HighlightStoppableRow[]> {
    return this.prisma.highlightPublication.findMany({
      where: { ...scope, status: { in: [...HIGHLIGHT_PENDING_PUBLICATION_STATUSES] } },
    });
  }
}
