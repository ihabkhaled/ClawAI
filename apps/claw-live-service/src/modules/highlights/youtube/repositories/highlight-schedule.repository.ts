import { Injectable } from '@nestjs/common';
import { HighlightVisibility } from '@claw/shared-types';

import { HighlightPublicationStatus, type Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import {
  HIGHLIGHT_PENDING_PUBLICATION_STATUSES,
  HIGHLIGHT_SCHEDULE_LOCK_PREFIX,
  HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightSpacedWrite } from '../enums/highlight-spaced-write.enum';
import type {
  HighlightLateMove,
  HighlightMovedUpload,
  HighlightRequeue,
  HighlightSpacedRequest,
} from '../types/highlight-publish-schedule.types';
import { highlightFalseOnDuplicate } from '../utilities/highlight-unique-violation.utility';

/**
 * Publish times of one channel (ADR-313). Every write of a time reads the channel's other times and
 * writes in one transaction under the channel's lock, so two requests, a retry and a moved upload
 * never take the same slot.
 */
@Injectable()
export class HighlightScheduleRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** All the uploads of a scheduled request, or none. */
  createSpaced(request: HighlightSpacedRequest): Promise<HighlightSpacedWrite> {
    const { userId, accountId, idempotencyKey, rows } = request;
    const times = rows.flatMap((row) => (row.publishAt instanceof Date ? [row.publishAt] : []));
    return this.prisma
      .$transaction(async (tx) => {
        await this.lock(tx, accountId);
        // Asked first: the same request sent twice must meet its own uploads, not "time taken".
        const stored = await tx.highlightPublication.count({ where: { userId, idempotencyKey } });
        if (stored > 0) return HighlightSpacedWrite.DUPLICATE;
        if (await this.isTaken(tx, accountId, times, null)) return HighlightSpacedWrite.TIME_TAKEN;
        for (const data of rows) await tx.highlightPublication.create({ data });
        return HighlightSpacedWrite.CREATED;
      })
      .catch((error: unknown) => {
        highlightFalseOnDuplicate(error);
        return HighlightSpacedWrite.DUPLICATE;
      });
  }

  /** The new time of a late upload, its old session dropped. Null when the lease is lost. */
  moveLate(move: HighlightLateMove): Promise<HighlightMovedUpload | null> {
    const { fence, accountId, leaseExpiresAt, after } = move;
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, accountId);
      const moved = {
        publishAt: after(await this.latest(tx, accountId, fence.id)),
        uploadSessionCipher: null,
        bytesSent: 0n,
      };
      const written = await tx.highlightPublication.updateMany({
        where: {
          id: fence.id,
          generation: fence.generation,
          leaseOwner: fence.owner,
          status: HighlightPublicationStatus.UPLOADING,
        },
        data: { ...moved, leaseExpiresAt },
      });
      return written.count === 1 ? moved : null;
    });
  }

  /**
   * Puts a retried upload back, on its own time unless another upload of the channel took it while
   * this one was out. False when the row changed or its "rendition:account" key is taken.
   */
  requeue(request: HighlightRequeue): Promise<boolean> {
    const { row, accountId, patch, after } = request;
    return this.prisma
      .$transaction(async (tx) => {
        await this.lock(tx, accountId);
        const publishAt = await this.freeTime(tx, accountId, row, after);
        const written = await tx.highlightPublication.updateMany({
          where: {
            id: row.id,
            generation: row.generation,
            status: row.status,
            bytesSent: row.bytesSent,
          },
          data: { ...patch, publishAt },
        });
        return written.count === 1;
      })
      .catch(highlightFalseOnDuplicate);
  }

  private async freeTime(
    tx: Prisma.TransactionClient,
    accountId: string,
    row: HighlightPublicationRow,
    after: HighlightRequeue['after'],
  ): Promise<Date | null> {
    const own = row.publishAt;
    const isFree = own === null || !(await this.isTaken(tx, accountId, [own], row.id));
    return isFree ? own : after(await this.latest(tx, accountId, row.id));
  }

  private async lock(tx: Prisma.TransactionClient, accountId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_SCHEDULE_LOCK_PREFIX}${accountId}`}, 0))`;
  }

  /**
   * The channel's times still pending: an upload yet to be sent (also one hidden for now, which may
   * be made PUBLIC again) and an uploaded PUBLIC one. Cancelled and failed ones never publish.
   */
  private pending(
    accountId: string,
    exceptId: string | null,
  ): Prisma.HighlightPublicationWhereInput {
    return {
      accountId,
      ...(exceptId === null ? {} : { id: { not: exceptId } }),
      status: { notIn: [HighlightPublicationStatus.CANCELLED, HighlightPublicationStatus.FAILED] },
      OR: [
        { visibility: HighlightVisibility.PUBLIC },
        { status: { in: [...HIGHLIGHT_PENDING_PUBLICATION_STATUSES] } },
      ],
    };
  }

  /** True when a time is less than a minute from a pending one of the channel. */
  private async isTaken(
    tx: Prisma.TransactionClient,
    accountId: string,
    times: readonly Date[],
    exceptId: string | null,
  ): Promise<boolean> {
    if (times.length === 0) return false;
    const near = times.map((time) => ({
      publishAt: {
        gt: new Date(time.getTime() - HIGHLIGHT_SCHEDULE_MS_PER_MINUTE),
        lt: new Date(time.getTime() + HIGHLIGHT_SCHEDULE_MS_PER_MINUTE),
      },
    }));
    const found = await tx.highlightPublication.findFirst({
      where: { AND: [this.pending(accountId, exceptId), { OR: near }] },
      select: { id: true },
    });
    return found !== null;
  }

  private async latest(
    tx: Prisma.TransactionClient,
    accountId: string,
    exceptId: string,
  ): Promise<Date | null> {
    const row = await tx.highlightPublication.findFirst({
      where: { AND: [this.pending(accountId, exceptId), { publishAt: { not: null } }] },
      orderBy: { publishAt: 'desc' },
      select: { publishAt: true },
    });
    return row?.publishAt ?? null;
  }
}
