import { and, type ModelAccessor, not, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { HighlightVisibility } from '@claw/shared-types';

import { type Contract, HighlightPublicationStatus } from '../../../../generated/prisma';
import { type PrismaSession } from '../../../../generated/prisma/client';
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
      .transaction(async (tx) => {
        await this.lock(tx, accountId);
        // Asked first: the same request sent twice must meet its own uploads, not "time taken".
        const stored = (
          await tx.orm.public.HighlightPublication.where({ userId, idempotencyKey }).aggregate(
            (agg) => ({ total: agg.count() }),
          )
        ).total;
        if (stored > 0) return HighlightSpacedWrite.DUPLICATE;
        if (await this.isTaken(tx, accountId, times, null)) return HighlightSpacedWrite.TIME_TAKEN;
        for (const data of rows) await tx.orm.public.HighlightPublication.create(data);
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
    return this.prisma.transaction(async (tx) => {
      await this.lock(tx, accountId);
      const moved = {
        publishAt: after(await this.latest(tx, accountId, fence.id)),
        uploadSessionCipher: null,
        bytesSent: 0n,
      };
      const written = await tx.orm.public.HighlightPublication.where({
        id: fence.id,
        generation: fence.generation,
        leaseOwner: fence.owner,
        status: HighlightPublicationStatus.UPLOADING,
      }).updateAndCount({ ...moved, leaseExpiresAt });
      return written === 1 ? moved : null;
    });
  }

  /**
   * Puts a retried upload back, on its own time unless another upload of the channel took it while
   * this one was out. False when the row changed or its "rendition:account" key is taken.
   */
  requeue(request: HighlightRequeue): Promise<boolean> {
    const { row, accountId, patch, after } = request;
    return this.prisma
      .transaction(async (tx) => {
        await this.lock(tx, accountId);
        const publishAt = await this.freeTime(tx, accountId, row, after);
        const written = await tx.orm.public.HighlightPublication.where({
          id: row.id,
          generation: row.generation,
          status: row.status,
          bytesSent: row.bytesSent,
        }).updateAndCount({ ...patch, publishAt });
        return written === 1;
      })
      .catch(highlightFalseOnDuplicate);
  }

  private async freeTime(
    tx: PrismaSession,
    accountId: string,
    row: HighlightPublicationRow,
    after: HighlightRequeue['after'],
  ): Promise<Date | null> {
    const own = row.publishAt;
    const isFree = own === null || !(await this.isTaken(tx, accountId, [own], row.id));
    return isFree ? own : after(await this.latest(tx, accountId, row.id));
  }

  private async lock(tx: PrismaSession, accountId: string): Promise<void> {
    await tx.execute(
      tx.raw
        .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_SCHEDULE_LOCK_PREFIX}${accountId}`}, 0))`
        .affectedCount()
        .build(),
    );
  }

  /**
   * The channel's times still pending: an upload yet to be sent (also one hidden for now, which may
   * be made PUBLIC again) and an uploaded PUBLIC one. Cancelled and failed ones never publish.
   */
  private pending(accountId: string, exceptId: string | null) {
    return (publication: ModelAccessor<Contract, 'HighlightPublication'>) =>
      and(
        publication.accountId.eq(accountId),
        ...(exceptId === null ? [] : [publication.id.neq(exceptId)]),
        not(
          publication.status.in([
            HighlightPublicationStatus.CANCELLED,
            HighlightPublicationStatus.FAILED,
          ]),
        ),
        or(
          publication.visibility.eq(HighlightVisibility.PUBLIC),
          publication.status.in([...HIGHLIGHT_PENDING_PUBLICATION_STATUSES]),
        ),
      );
  }

  /** True when a time is less than a minute from a pending one of the channel. */
  private async isTaken(
    tx: PrismaSession,
    accountId: string,
    times: readonly Date[],
    exceptId: string | null,
  ): Promise<boolean> {
    if (times.length === 0) return false;
    const pending = this.pending(accountId, exceptId);
    const found = await tx.orm.public.HighlightPublication.where((publication) =>
      and(
        pending(publication),
        or(
          ...times.map((time) =>
            and(
              publication.publishAt.gt(new Date(time.getTime() - HIGHLIGHT_SCHEDULE_MS_PER_MINUTE)),
              publication.publishAt.lt(new Date(time.getTime() + HIGHLIGHT_SCHEDULE_MS_PER_MINUTE)),
            ),
          ),
        ),
      ),
    )
      .select('id')
      .first();
    return found !== null;
  }

  private async latest(
    tx: PrismaSession,
    accountId: string,
    exceptId: string,
  ): Promise<Date | null> {
    const row = await tx.orm.public.HighlightPublication.where(this.pending(accountId, exceptId))
      .where((publication) => publication.publishAt.isNotNull())
      .orderBy((publication) => publication.publishAt.desc())
      .select('publishAt')
      .first();
    return row?.publishAt ?? null;
  }
}
