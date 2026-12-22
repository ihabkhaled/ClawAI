import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightTiktokPostStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { sha256Hex } from '../../../../common/utilities/hash.utility';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightFalseOnDuplicate } from '../../youtube/utilities/highlight-unique-violation.utility';
import {
  HIGHLIGHT_TIKTOK_DONE_STATUSES,
  HIGHLIGHT_TIKTOK_LIST_MAX,
  HIGHLIGHT_TIKTOK_LOCK_PREFIX,
  HIGHLIGHT_TIKTOK_PENDING_STATUSES,
  HIGHLIGHT_TIKTOK_POST_INCLUDE,
  HIGHLIGHT_TIKTOK_TICK_BATCH,
} from '../constants/highlight-tiktok.constants';
import type {
  HighlightTiktokCancelScope,
  HighlightTiktokFence,
  HighlightTiktokNewPost,
  HighlightTiktokPostPatch,
  HighlightTiktokPostRow,
  HighlightTiktokSendEntry,
} from '../types/highlight-tiktok.types';
import { highlightTiktokHeldBy } from '../utilities/highlight-tiktok-held-by.utility';

/**
 * The TikTok queue. Whatever changes an account's schedule runs under that TikTok account's
 * advisory lock; every other write is conditional on the row being as it was read.
 */
@Injectable()
export class HighlightTiktokPostRepository {
  constructor(private readonly prisma: PrismaService) {}

  withAccountLock<T>(
    openId: string,
    work: (db: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (db) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_TIKTOK_LOCK_PREFIX}${openId}`}, 0))`;
      return work(db);
    });
  }

  findByKey(userId: string, idempotencyKey: string): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: { userId, idempotencyKey },
      orderBy: { publishAt: 'asc' },
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  /** Owner-scoped, and invisible once the job is being deleted. Latest time first. */
  listOwned(userId: string, jobId: string | undefined): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: {
        userId,
        ...(jobId === undefined ? {} : { jobId }),
        job: { userId, status: { not: HighlightJobStatus.DELETING } },
      },
      orderBy: { publishAt: 'desc' },
      take: HIGHLIGHT_TIKTOK_LIST_MAX,
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  findOwned(userId: string, postId: string): Promise<HighlightTiktokPostRow | null> {
    return this.prisma.highlightTiktokPost.findFirst({
      where: { id: postId, userId, job: { userId, status: { not: HighlightJobStatus.DELETING } } },
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  findById(postId: string): Promise<HighlightTiktokPostRow | null> {
    return this.prisma.highlightTiktokPost.findUnique({
      where: { id: postId },
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  listForAccount(accountId: string): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: { accountId, status: { in: [...HIGHLIGHT_TIKTOK_PENDING_STATUSES] } },
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  countPending(userId: string): Promise<number> {
    return this.prisma.highlightTiktokPost.count({
      where: { userId, status: { in: [...HIGHLIGHT_TIKTOK_PENDING_STATUSES] } },
    });
  }

  async heldBytes(userId: string): Promise<number> {
    const rows = await this.prisma.highlightTiktokPost.findMany({
      where: { userId, releasedAt: null },
      select: { heldBytes: true },
    });
    return rows.reduce((total, row) => total + Number(row.heldBytes), 0);
  }

  /** Which of these "rendition:openId" keys are already taken. */
  async takenKeys(keys: readonly string[]): Promise<number> {
    return this.prisma.highlightTiktokPost.count({ where: { activeKey: { in: [...keys] } } });
  }

  /** The waiting posts of one TikTok account, earliest first. */
  queued(db: Prisma.TransactionClient, openId: string): Promise<HighlightTiktokPostRow[]> {
    return db.highlightTiktokPost.findMany({
      where: { openId, status: HighlightTiktokPostStatus.QUEUED },
      orderBy: { publishAt: 'asc' },
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  /** When TikTok was asked to post to this account since `since`, deleted jobs included. */
  async sentSince(db: Prisma.TransactionClient, openId: string, since: Date): Promise<Date[]> {
    const rows = await db.highlightTiktokSend.findMany({
      where: { openKey: sha256Hex(openId), sentAt: { gt: since } },
      select: { sentAt: true },
    });
    return rows.map((row) => row.sentAt);
  }

  /**
   * The last write before TikTok is asked, in one transaction: the post is still the holder's, its
   * clip and job are not being deleted, and the call goes into the send history.
   */
  markAsking(
    fence: HighlightTiktokFence,
    patch: HighlightTiktokPostPatch,
    send: HighlightTiktokSendEntry,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (db) => {
      const written = await db.highlightTiktokPost.updateMany({
        where: {
          ...highlightTiktokHeldBy(fence),
          clip: { status: { not: HighlightClipStatus.DELETED } },
          job: { status: { not: HighlightJobStatus.DELETING } },
        },
        data: patch,
      });
      if (written.count !== 1) return false;
      await db.highlightTiktokSend.create({
        data: { id: send.id, openKey: sha256Hex(send.openId), sentAt: send.sentAt },
      });
      return true;
    });
  }

  /** TikTok refused the call and said so: nothing was created, so it does not count. */
  async forgetSend(id: string): Promise<void> {
    await this.prisma.highlightTiktokSend.deleteMany({ where: { id } });
  }

  async pruneSends(before: Date): Promise<void> {
    await this.prisma.highlightTiktokSend.deleteMany({ where: { sentAt: { lt: before } } });
  }

  /** The posts of a clip or job TikTok has not been asked about. */
  unsent(scope: HighlightTiktokCancelScope): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: {
        ...scope,
        status: { in: [HighlightTiktokPostStatus.QUEUED, HighlightTiktokPostStatus.POSTING] },
        initStartedAt: null,
      },
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  /** False when a unique key (a double submit) refused a row. */
  async insert(
    db: Prisma.TransactionClient,
    rows: readonly HighlightTiktokNewPost[],
  ): Promise<boolean> {
    return db.highlightTiktokPost
      .createMany({ data: [...rows] })
      .then(() => true)
      .catch(highlightFalseOnDuplicate);
  }

  async move(
    db: Prisma.TransactionClient,
    post: { id: string; generation: number },
    publishAt: Date,
  ): Promise<void> {
    await db.highlightTiktokPost.updateMany({
      where: {
        id: post.id,
        generation: post.generation,
        status: HighlightTiktokPostStatus.QUEUED,
      },
      data: { publishAt },
    });
  }

  async markHeld(ids: readonly string[], heldAt: Date): Promise<void> {
    await this.prisma.highlightTiktokPost.updateMany({
      where: { id: { in: [...ids] } },
      data: { heldAt },
    });
  }

  async remove(ids: readonly string[]): Promise<void> {
    await this.prisma.highlightTiktokPost.deleteMany({ where: { id: { in: [...ids] } } });
  }

  /** True while this account has a call in flight or sent one less than `gapMs` ago. */
  async isBusy(
    db: Prisma.TransactionClient,
    openId: string,
    now: Date,
    gapMs: number,
  ): Promise<boolean> {
    const holding = await db.highlightTiktokPost.count({
      where: { openId, status: HighlightTiktokPostStatus.POSTING, leaseExpiresAt: { gt: now } },
    });
    const since = new Date(now.getTime() - gapMs);
    return holding > 0 || (await this.sentSince(db, openId, since)).length > 0;
  }

  /** Takes a waiting post for sending. A new generation fences off whoever held it before. */
  async claim(
    db: Prisma.TransactionClient,
    post: { id: string; generation: number },
    owner: string,
    leaseExpiresAt: Date,
  ): Promise<boolean> {
    const claimed = await db.highlightTiktokPost.updateMany({
      where: {
        id: post.id,
        generation: post.generation,
        status: HighlightTiktokPostStatus.QUEUED,
        heldAt: { not: null },
      },
      data: {
        status: HighlightTiktokPostStatus.POSTING,
        leaseOwner: owner,
        leaseExpiresAt,
        generation: { increment: 1 },
        initStartedAt: null,
        publishId: null,
      },
    });
    return claimed.count === 1;
  }

  /** A write of the holder. False when the post was taken from it (cancel, disconnect, recovery). */
  async fenced(fence: HighlightTiktokFence, patch: HighlightTiktokPostPatch): Promise<boolean> {
    const written = await this.prisma.highlightTiktokPost.updateMany({
      where: highlightTiktokHeldBy(fence),
      data: patch,
    });
    return written.count === 1;
  }

  /**
   * Writes only when the row is still as it was read. `initStartedAt` is part of the check, so a
   * cancel and the sender calling TikTok can never both succeed.
   */
  async patchUnchanged(
    post: {
      id: string;
      generation: number;
      status: HighlightTiktokPostStatus;
      initStartedAt: Date | null;
    },
    patch: HighlightTiktokPostPatch,
  ): Promise<boolean> {
    const written = await this.prisma.highlightTiktokPost.updateMany({
      where: {
        id: post.id,
        generation: post.generation,
        status: post.status,
        initStartedAt: post.initStartedAt,
      },
      data: { ...patch, generation: { increment: 1 } },
    });
    return written.count === 1;
  }

  staleLeases(now: Date): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: { status: HighlightTiktokPostStatus.POSTING, leaseExpiresAt: { lt: now } },
      take: HIGHLIGHT_TIKTOK_TICK_BATCH,
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  /** Waiting posts whose clip the user deleted or whose job is being deleted. */
  queuedWithoutClip(): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: {
        status: HighlightTiktokPostStatus.QUEUED,
        OR: [
          { clip: { status: HighlightClipStatus.DELETED } },
          { job: { status: HighlightJobStatus.DELETING } },
        ],
      },
      take: HIGHLIGHT_TIKTOK_TICK_BATCH,
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  /** Waiting posts whose file was never held: their request died between the row and the file. */
  queuedWithoutFile(createdBefore: Date): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: {
        status: HighlightTiktokPostStatus.QUEUED,
        heldAt: null,
        createdAt: { lt: createdBefore },
      },
      take: HIGHLIGHT_TIKTOK_TICK_BATCH,
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  async openIdsWithQueued(): Promise<string[]> {
    const rows = await this.prisma.highlightTiktokPost.findMany({
      where: { status: HighlightTiktokPostStatus.QUEUED },
      select: { openId: true },
      distinct: ['openId'],
    });
    return [...new Set(rows.map((row) => row.openId))];
  }

  dueStatusChecks(now: Date): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: { status: HighlightTiktokPostStatus.PROCESSING, nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: 'asc' },
      take: HIGHLIGHT_TIKTOK_TICK_BATCH,
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  /** One replica asks TikTok about a post: the others find the next question already planned. */
  async claimStatusCheck(
    post: { id: string; generation: number },
    now: Date,
    next: Date,
  ): Promise<boolean> {
    const claimed = await this.prisma.highlightTiktokPost.updateMany({
      where: {
        id: post.id,
        generation: post.generation,
        status: HighlightTiktokPostStatus.PROCESSING,
        nextAttemptAt: { lte: now },
      },
      data: { nextAttemptAt: next },
    });
    return claimed.count === 1;
  }

  /**
   * Posts whose held file has no further use. An unknown outcome keeps it while TikTok may still be
   * pulling it.
   */
  releasable(now: Date): Promise<HighlightTiktokPostRow[]> {
    return this.prisma.highlightTiktokPost.findMany({
      where: {
        releasedAt: null,
        OR: [
          { status: { in: [...HIGHLIGHT_TIKTOK_DONE_STATUSES] } },
          {
            status: HighlightTiktokPostStatus.OUTCOME_UNKNOWN,
            OR: [{ pullExpiresAt: null }, { pullExpiresAt: { lte: now } }],
          },
        ],
      },
      take: HIGHLIGHT_TIKTOK_TICK_BATCH,
      include: HIGHLIGHT_TIKTOK_POST_INCLUDE,
    });
  }

  async markReleased(postId: string, releasedAt: Date): Promise<void> {
    await this.prisma.highlightTiktokPost.updateMany({
      where: { id: postId },
      data: { releasedAt },
    });
  }

  /** Of these posts, the ones that still have a use for a held file. */
  async unreleased(ids: readonly string[]): Promise<Set<string>> {
    const rows = await this.prisma.highlightTiktokPost.findMany({
      where: { id: { in: [...ids] }, releasedAt: null },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }

  /** The other posts of a rendition that still wait for TikTok. */
  otherPendingOfRendition(renditionId: string, postId: string): Promise<number> {
    return this.prisma.highlightTiktokPost.count({
      where: {
        renditionId,
        id: { not: postId },
        status: { in: [...HIGHLIGHT_TIKTOK_PENDING_STATUSES] },
      },
    });
  }

  /** The captions of finished posts go with the job's results (the 4-hour wipe, ADR-249). */
  async blankWipedTitles(): Promise<void> {
    await this.prisma.highlightTiktokPost.updateMany({
      where: {
        releasedAt: { not: null },
        title: { not: '' },
        job: { resultsWipedAt: { not: null } },
      },
      data: { title: '' },
    });
  }
}
