import { Injectable } from '@nestjs/common';
import { type HighlightErrorCode } from '@claw/shared-types';

import {
  HighlightPublicationStatus,
  HighlightYoutubeAccountStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_UPLOAD_INCLUDE } from '../constants/highlight-publication-select.constants';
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
  listClaimable(now: Date): Promise<HighlightUploadCandidate[]> {
    return this.prisma.highlightPublication.findMany({
      where: {
        account: { status: HighlightYoutubeAccountStatus.ACTIVE },
        OR: [
          {
            status: { in: [...HIGHLIGHT_WAITING_PUBLICATION_STATUSES] },
            OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
          },
          { status: HighlightPublicationStatus.UPLOADING, leaseExpiresAt: { lt: now } },
        ],
      },
      orderBy: { createdAt: 'asc' },
      take: HIGHLIGHT_UPLOAD_CANDIDATES,
      select: {
        id: true,
        userId: true,
        accountId: true,
        status: true,
        generation: true,
        createdAt: true,
        publishAt: true,
      },
    });
  }

  /**
   * Takes one upload under a global lock: at most two run on all replicas, and one per channel.
   */
  claim(request: HighlightClaimRequest): Promise<boolean> {
    const { candidate, owner, now } = request;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${HIGHLIGHT_CLAIM_LOCK_KEY}, 0))`;
      const running = await tx.highlightPublication.findMany({
        where: { status: HighlightPublicationStatus.UPLOADING, leaseExpiresAt: { gte: now } },
        select: { accountId: true },
        take: HIGHLIGHT_UPLOADS_GLOBAL,
      });
      const channelBusy = running.some((row) => row.accountId === candidate.accountId);
      if (running.length >= HIGHLIGHT_UPLOADS_GLOBAL || channelBusy) return false;
      const claimed = await tx.highlightPublication.updateMany({
        where: { id: candidate.id, generation: candidate.generation, status: candidate.status },
        data: {
          status: HighlightPublicationStatus.UPLOADING,
          leaseOwner: owner,
          leaseExpiresAt: new Date(now.getTime() + HIGHLIGHT_UPLOAD_LEASE_MS),
          generation: { increment: 1 },
          errorCode: null,
          nextAttemptAt: null,
        },
      });
      return claimed.count === 1;
    });
  }

  findForUpload(publicationId: string): Promise<HighlightUploadRow | null> {
    return this.prisma.highlightPublication.findUnique({
      where: { id: publicationId },
      include: HIGHLIGHT_UPLOAD_INCLUDE,
    });
  }

  /** A write by the lease holder. False means the lease is lost: stop at once. */
  async write(
    fence: HighlightPublicationFence,
    patch: HighlightPublicationPatch,
  ): Promise<boolean> {
    const written = await this.prisma.highlightPublication.updateMany({
      where: {
        id: fence.id,
        generation: fence.generation,
        leaseOwner: fence.owner,
        status: HighlightPublicationStatus.UPLOADING,
      },
      data: patch,
    });
    return written.count === 1;
  }

  /** On shutdown: this replica's uploads go back to the queue with their sessions. */
  async releaseOwned(owner: string): Promise<number> {
    const released = await this.prisma.highlightPublication.updateMany({
      where: { leaseOwner: owner, status: HighlightPublicationStatus.UPLOADING },
      data: {
        status: HighlightPublicationStatus.QUEUED,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    return released.count;
  }

  /** Holds every other waiting upload of one channel. */
  async holdAccount(accountId: string, errorCode: HighlightErrorCode, until: Date): Promise<void> {
    await this.prisma.highlightPublication.updateMany({
      where: { accountId, status: { in: [...HIGHLIGHT_WAITING_PUBLICATION_STATUSES] } },
      data: {
        status: HighlightPublicationStatus.WAITING_QUOTA,
        errorCode,
        nextAttemptAt: until,
      },
    });
  }

  /** Queued or abandoned uploads older than the queue allows. */
  listExpired(createdBefore: Date, now: Date, take: number): Promise<HighlightExpiredRow[]> {
    return this.prisma.highlightPublication.findMany({
      where: {
        createdAt: { lt: createdBefore },
        OR: [
          { status: { in: [...HIGHLIGHT_WAITING_PUBLICATION_STATUSES] } },
          { status: HighlightPublicationStatus.UPLOADING, leaseExpiresAt: { lt: now } },
        ],
      },
      take,
    });
  }

  /** PROCESSING uploads due for a status check, with their channel. */
  listProcessingDue(now: Date, take: number): Promise<HighlightUploadRow[]> {
    return this.prisma.highlightPublication.findMany({
      where: {
        status: HighlightPublicationStatus.PROCESSING,
        account: { status: HighlightYoutubeAccountStatus.ACTIVE },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { nextAttemptAt: 'asc' },
      take,
      include: HIGHLIGHT_UPLOAD_INCLUDE,
    });
  }

  /** Moves the next check forward first, so two replicas never ask about the same video. */
  async claimPoll(publicationId: string, previous: Date | null, next: Date): Promise<boolean> {
    const claimed = await this.prisma.highlightPublication.updateMany({
      where: {
        id: publicationId,
        status: HighlightPublicationStatus.PROCESSING,
        nextAttemptAt: previous,
      },
      data: { nextAttemptAt: next },
    });
    return claimed.count === 1;
  }

  async settleProcessing(
    publicationId: string,
    patch: HighlightPublicationPatch,
  ): Promise<boolean> {
    const written = await this.prisma.highlightPublication.updateMany({
      where: { id: publicationId, status: HighlightPublicationStatus.PROCESSING },
      data: patch,
    });
    return written.count === 1;
  }

  async listStuckProcessing(createdBefore: Date, take: number): Promise<string[]> {
    const rows = await this.prisma.highlightPublication.findMany({
      where: { status: HighlightPublicationStatus.PROCESSING, createdAt: { lt: createdBefore } },
      select: { id: true },
      take,
    });
    return rows.map((row) => row.id);
  }

  listFinishedDue(
    now: Date,
    take: number,
  ): Promise<Prisma.HighlightPublicationGetPayload<object>[]> {
    return this.prisma.highlightPublication.findMany({
      where: { finishedEventPendingAt: { lte: now } },
      orderBy: { finishedEventPendingAt: 'asc' },
      take,
    });
  }

  async moveFinishedMarker(publicationId: string, marker: Date, next: Date | null): Promise<void> {
    await this.prisma.highlightPublication.updateMany({
      where: { id: publicationId, finishedEventPendingAt: marker },
      data: { finishedEventPendingAt: next },
    });
  }
}
