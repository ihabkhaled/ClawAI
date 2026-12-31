import { and, or } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { type HighlightErrorCode } from '@claw/shared-types';

import {
  type HighlightPublication,
  HighlightPublicationStatus,
  HighlightYoutubeAccountStatus,
} from '../../../../generated/prisma';
import { type PrismaModels } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS,
  HIGHLIGHT_PUBLISH_SOURCE_COLUMNS,
} from '../constants/highlight-publication-select.constants';
import {
  HIGHLIGHT_CLAIM_LOCK_KEY,
  HIGHLIGHT_UPLOAD_CANDIDATES,
  HIGHLIGHT_UPLOAD_LEASE_MS,
  HIGHLIGHT_UPLOADS_GLOBAL,
  HIGHLIGHT_WAITING_PUBLICATION_STATUSES,
} from '../constants/highlight-youtube-upload.constants';
import type {
  HighlightClaimRequest,
  HighlightExpiredRow,
  HighlightPublicationFence,
  HighlightPublicationPatch,
  HighlightUploadCandidate,
  HighlightUploadRow,
} from '../types/highlight-publication.types';

/**
 * The upload queue. A claim bumps `generation`; every later write of the holder names that
 * generation, so a cancel, a delete or another claim makes a stale holder write nothing.
 */
@Injectable()
export class HighlightUploadQueueRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Due uploads and uploads whose holder is gone, on channels that still work. */
  async listClaimable(now: Date): Promise<HighlightUploadCandidate[]> {
    return this.prisma.orm.public.HighlightPublication.where((publication) =>
      and(
        publication.account.some({ status: HighlightYoutubeAccountStatus.ACTIVE }),
        or(
          and(
            publication.status.in([...HIGHLIGHT_WAITING_PUBLICATION_STATUSES]),
            or(publication.nextAttemptAt.isNull(), publication.nextAttemptAt.lte(now)),
          ),
          and(
            publication.status.eq(HighlightPublicationStatus.UPLOADING),
            publication.leaseExpiresAt.lt(now),
          ),
        ),
      ),
    )
      .select('id', 'userId', 'accountId', 'status', 'generation', 'createdAt', 'publishAt')
      .orderBy((publication) => publication.createdAt.asc())
      .limit(HIGHLIGHT_UPLOAD_CANDIDATES)
      .all();
  }

  /**
   * Takes one upload under a global lock: at most two run on all replicas, and one per channel.
   */
  claim(request: HighlightClaimRequest): Promise<boolean> {
    const { candidate, owner, now } = request;
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${HIGHLIGHT_CLAIM_LOCK_KEY}, 0))`
          .affectedCount()
          .build(),
      );
      const running = await tx.orm.public.HighlightPublication.where({
        status: HighlightPublicationStatus.UPLOADING,
      })
        .where((publication) => publication.leaseExpiresAt.gte(now))
        .select('accountId')
        .limit(HIGHLIGHT_UPLOADS_GLOBAL)
        .all();
      const channelBusy = running.some((row) => row.accountId === candidate.accountId);
      if (running.length >= HIGHLIGHT_UPLOADS_GLOBAL || channelBusy) return false;
      const claimed = await tx.orm.public.HighlightPublication.where({
        id: candidate.id,
        generation: candidate.generation,
        status: candidate.status,
      }).updateAndCount((publication, { fns }) => ({
        status: HighlightPublicationStatus.UPLOADING,
        leaseOwner: owner,
        leaseExpiresAt: new Date(now.getTime() + HIGHLIGHT_UPLOAD_LEASE_MS),
        generation: fns.add(publication.generation, 1),
        errorCode: null,
        nextAttemptAt: null,
      }));
      return claimed === 1;
    });
  }

  async findForUpload(publicationId: string): Promise<HighlightUploadRow | null> {
    const [row] = await this.uploadRows(
      this.prisma.orm.public.HighlightPublication.where({ id: publicationId }).limit(1),
    );
    return row ?? null;
  }

  /** A write by the lease holder. False means the lease is lost: stop at once. */
  async write(
    fence: HighlightPublicationFence,
    patch: HighlightPublicationPatch,
  ): Promise<boolean> {
    const written = await this.prisma.orm.public.HighlightPublication.where({
      id: fence.id,
      generation: fence.generation,
      leaseOwner: fence.owner,
      status: HighlightPublicationStatus.UPLOADING,
    }).updateAndCount(patch);
    return written === 1;
  }

  /** On shutdown: this replica's uploads go back to the queue with their sessions. */
  async releaseOwned(owner: string): Promise<number> {
    const released = await this.prisma.orm.public.HighlightPublication.where({
      leaseOwner: owner,
      status: HighlightPublicationStatus.UPLOADING,
    }).updateAndCount({
      status: HighlightPublicationStatus.QUEUED,
      leaseOwner: null,
      leaseExpiresAt: null,
    });
    return released;
  }

  /** Holds every other waiting upload of one channel. */
  async holdAccount(accountId: string, errorCode: HighlightErrorCode, until: Date): Promise<void> {
    await this.prisma.orm.public.HighlightPublication.where({ accountId })
      .where((publication) => publication.status.in([...HIGHLIGHT_WAITING_PUBLICATION_STATUSES]))
      .updateAndCount({
        status: HighlightPublicationStatus.WAITING_QUOTA,
        errorCode,
        nextAttemptAt: until,
      });
  }

  /** Queued or abandoned uploads older than the queue allows. */
  async listExpired(createdBefore: Date, now: Date, take: number): Promise<HighlightExpiredRow[]> {
    return this.prisma.orm.public.HighlightPublication.where((publication) =>
      and(
        publication.createdAt.lt(createdBefore),
        or(
          publication.status.in([...HIGHLIGHT_WAITING_PUBLICATION_STATUSES]),
          and(
            publication.status.eq(HighlightPublicationStatus.UPLOADING),
            publication.leaseExpiresAt.lt(now),
          ),
        ),
      ),
    )
      .limit(take)
      .all();
  }

  /** PROCESSING uploads due for a status check, with their channel. */
  async listProcessingDue(now: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.uploadRows(
      this.prisma.orm.public.HighlightPublication.where((publication) =>
        and(
          publication.status.eq(HighlightPublicationStatus.PROCESSING),
          publication.account.some({ status: HighlightYoutubeAccountStatus.ACTIVE }),
          or(publication.nextAttemptAt.isNull(), publication.nextAttemptAt.lte(now)),
        ),
      )
        .orderBy((publication) => publication.nextAttemptAt.asc())
        .limit(take),
    );
  }

  /** Moves the next check forward first, so two replicas never ask about the same video. */
  async claimPoll(publicationId: string, previous: Date | null, next: Date): Promise<boolean> {
    const claimed = await this.prisma.orm.public.HighlightPublication.where({
      id: publicationId,
      status: HighlightPublicationStatus.PROCESSING,
      nextAttemptAt: previous,
    }).updateAndCount({ nextAttemptAt: next });
    return claimed === 1;
  }

  async settleProcessing(
    publicationId: string,
    patch: HighlightPublicationPatch,
  ): Promise<boolean> {
    const written = await this.prisma.orm.public.HighlightPublication.where({
      id: publicationId,
      status: HighlightPublicationStatus.PROCESSING,
    }).updateAndCount(patch);
    return written === 1;
  }

  async listStuckProcessing(createdBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.orm.public.HighlightPublication.where({
      status: HighlightPublicationStatus.PROCESSING,
    })
      .where((publication) => publication.createdAt.lt(createdBefore))
      .select('id')
      .limit(take)
      .all();
    return rows.map((row) => row.id);
  }

  async listFinishedDue(now: Date, take: number): Promise<HighlightPublication[]> {
    return this.prisma.orm.public.HighlightPublication.where((publication) =>
      publication.finishedEventPendingAt.lte(now),
    )
      .orderBy((publication) => publication.finishedEventPendingAt.asc())
      .limit(take)
      .all();
  }

  async moveFinishedMarker(publicationId: string, marker: Date, next: Date | null): Promise<void> {
    await this.prisma.orm.public.HighlightPublication.where({
      id: publicationId,
      finishedEventPendingAt: marker,
    }).updateAndCount({ finishedEventPendingAt: next });
  }

  /** Runs a narrowed publication query with what an upload needs to know. */
  private async uploadRows(
    publications: PrismaModels['HighlightPublication'],
  ): Promise<HighlightUploadRow[]> {
    const rows = await publications
      .include('account')
      .include('rendition', (rendition) =>
        rendition.select('status', 'videoAssetId').include('clip', (clip) => clip.select('status')),
      )
      .include('job', (job) =>
        job.select(
          'status',
          'platform',
          'watchUrl',
          'sourceUrl',
          ...HIGHLIGHT_PUBLISH_SOURCE_COLUMNS,
          ...HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS,
        ),
      )
      .all();
    return rows.map((row) => {
      const { rendition, ...publication } = withRelation(withRelation(row, 'rendition'), 'job');
      return { ...publication, rendition: withRelation(rendition, 'clip') };
    });
  }
}
