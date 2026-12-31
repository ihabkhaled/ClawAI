import { and, or } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightTiktokPostStatus,
} from '../../../../generated/prisma';
import { type PrismaModels, type PrismaSession } from '../../../../generated/prisma/client';
import { sha256Hex } from '../../../../common/utilities/hash.utility';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightFalseOnDuplicate } from '../../youtube/utilities/highlight-unique-violation.utility';
import {
  HIGHLIGHT_TIKTOK_DONE_STATUSES,
  HIGHLIGHT_TIKTOK_LIST_MAX,
  HIGHLIGHT_TIKTOK_LOCK_PREFIX,
  HIGHLIGHT_TIKTOK_PENDING_STATUSES,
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

  withAccountLock<T>(openId: string, work: (db: PrismaSession) => Promise<T>): Promise<T> {
    return this.prisma.transaction(async (db) => {
      await db.execute(
        db.raw
          .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_TIKTOK_LOCK_PREFIX}${openId}`}, 0))`
          .affectedCount()
          .build(),
      );
      return work(db);
    });
  }

  findByKey(userId: string, idempotencyKey: string): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where({ userId, idempotencyKey })
        .orderBy((post) => post.publishAt.asc()),
    );
  }

  /** Owner-scoped, and invisible once the job is being deleted. Latest time first. */
  listOwned(userId: string, jobId: string | undefined): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where(jobId === undefined ? { userId } : { userId, jobId })
        .where((post) =>
          post.job.some((job) =>
            and(job.userId.eq(userId), job.status.neq(HighlightJobStatus.DELETING)),
          ),
        )
        .orderBy((post) => post.publishAt.desc())
        .limit(HIGHLIGHT_TIKTOK_LIST_MAX),
    );
  }

  findOwned(userId: string, postId: string): Promise<HighlightTiktokPostRow | null> {
    return this.firstRow(
      this.posts()
        .where({ id: postId, userId })
        .where((post) =>
          post.job.some((job) =>
            and(job.userId.eq(userId), job.status.neq(HighlightJobStatus.DELETING)),
          ),
        ),
    );
  }

  findById(postId: string): Promise<HighlightTiktokPostRow | null> {
    return this.firstRow(this.posts().where({ id: postId }));
  }

  listForAccount(accountId: string): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where({ accountId })
        .where((post) => post.status.in([...HIGHLIGHT_TIKTOK_PENDING_STATUSES])),
    );
  }

  countPending(userId: string): Promise<number> {
    return this.prisma.orm.public.HighlightTiktokPost.where({ userId })
      .where((post) => post.status.in([...HIGHLIGHT_TIKTOK_PENDING_STATUSES]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async heldBytes(userId: string): Promise<number> {
    const rows = await this.prisma.orm.public.HighlightTiktokPost.where({
      userId,
      releasedAt: null,
    })
      .select('heldBytes')
      .all();
    return rows.reduce((total, row) => total + Number(row.heldBytes), 0);
  }

  /** Which of these "rendition:openId" keys are already taken. */
  async takenKeys(keys: readonly string[]): Promise<number> {
    return this.prisma.orm.public.HighlightTiktokPost.where((post) => post.activeKey.in([...keys]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** The waiting posts of one TikTok account, earliest first. */
  queued(db: PrismaSession, openId: string): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts(db)
        .where({ openId, status: HighlightTiktokPostStatus.QUEUED })
        .orderBy((post) => post.publishAt.asc()),
    );
  }

  /** When TikTok was asked to post to this account since `since`, deleted jobs included. */
  async sentSince(db: PrismaSession, openId: string, since: Date): Promise<Date[]> {
    const rows = await db.orm.public.HighlightTiktokSend.where({ openKey: sha256Hex(openId) })
      .where((send) => send.sentAt.gt(since))
      .select('sentAt')
      .all();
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
    return this.prisma.transaction(async (db) => {
      const written = await db.orm.public.HighlightTiktokPost.where(highlightTiktokHeldBy(fence))
        .where((post) =>
          and(
            post.clip.some((clip) => clip.status.neq(HighlightClipStatus.DELETED)),
            post.job.some((job) => job.status.neq(HighlightJobStatus.DELETING)),
          ),
        )
        .updateAndCount(patch);
      if (written !== 1) return false;
      await db.orm.public.HighlightTiktokSend.create({
        id: send.id,
        openKey: sha256Hex(send.openId),
        sentAt: send.sentAt,
      });
      return true;
    });
  }

  /** TikTok refused the call and said so: nothing was created, so it does not count. */
  async forgetSend(id: string): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokSend.where({ id }).deleteAndCount();
  }

  async pruneSends(before: Date): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokSend.where((send) =>
      send.sentAt.lt(before),
    ).deleteAndCount();
  }

  /** The posts of a clip or job TikTok has not been asked about. */
  unsent(scope: HighlightTiktokCancelScope): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where(scope)
        .where((post) =>
          and(
            post.status.in([HighlightTiktokPostStatus.QUEUED, HighlightTiktokPostStatus.POSTING]),
            post.initStartedAt.isNull(),
          ),
        ),
    );
  }

  /** False when a unique key (a double submit) refused a row. */
  async insert(db: PrismaSession, rows: readonly HighlightTiktokNewPost[]): Promise<boolean> {
    return db.orm.public.HighlightTiktokPost.createAndCount([...rows])
      .then(() => true)
      .catch(highlightFalseOnDuplicate);
  }

  async move(
    db: PrismaSession,
    post: { id: string; generation: number },
    publishAt: Date,
  ): Promise<void> {
    await db.orm.public.HighlightTiktokPost.where({
      id: post.id,
      generation: post.generation,
      status: HighlightTiktokPostStatus.QUEUED,
    }).updateAndCount({ publishAt });
  }

  async markHeld(ids: readonly string[], heldAt: Date): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokPost.where((post) =>
      post.id.in([...ids]),
    ).updateAndCount({ heldAt });
  }

  async remove(ids: readonly string[]): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokPost.where((post) =>
      post.id.in([...ids]),
    ).deleteAndCount();
  }

  /** True while this account has a call in flight or sent one less than `gapMs` ago. */
  async isBusy(db: PrismaSession, openId: string, now: Date, gapMs: number): Promise<boolean> {
    const holding = (
      await db.orm.public.HighlightTiktokPost.where({
        openId,
        status: HighlightTiktokPostStatus.POSTING,
      })
        .where((post) => post.leaseExpiresAt.gt(now))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    const since = new Date(now.getTime() - gapMs);
    return holding > 0 || (await this.sentSince(db, openId, since)).length > 0;
  }

  /** Takes a waiting post for sending. A new generation fences off whoever held it before. */
  async claim(
    db: PrismaSession,
    post: { id: string; generation: number },
    owner: string,
    leaseExpiresAt: Date,
  ): Promise<boolean> {
    const claimed = await db.orm.public.HighlightTiktokPost.where({
      id: post.id,
      generation: post.generation,
      status: HighlightTiktokPostStatus.QUEUED,
    })
      .where((row) => row.heldAt.isNotNull())
      .updateAndCount((row, { fns }) => ({
        status: HighlightTiktokPostStatus.POSTING,
        leaseOwner: owner,
        leaseExpiresAt,
        generation: fns.add(row.generation, 1),
        initStartedAt: null,
        publishId: null,
      }));
    return claimed === 1;
  }

  /** A write of the holder. False when the post was taken from it (cancel, disconnect, recovery). */
  async fenced(fence: HighlightTiktokFence, patch: HighlightTiktokPostPatch): Promise<boolean> {
    const written = await this.prisma.orm.public.HighlightTiktokPost.where(
      highlightTiktokHeldBy(fence),
    ).updateAndCount(patch);
    return written === 1;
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
    const written = await this.prisma.orm.public.HighlightTiktokPost.where({
      id: post.id,
      generation: post.generation,
      status: post.status,
      initStartedAt: post.initStartedAt,
    }).updateAndCount({ ...patch, generation: post.generation + 1 });
    return written === 1;
  }

  staleLeases(now: Date): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where({ status: HighlightTiktokPostStatus.POSTING })
        .where((post) => post.leaseExpiresAt.lt(now))
        .limit(HIGHLIGHT_TIKTOK_TICK_BATCH),
    );
  }

  /** Waiting posts whose clip the user deleted or whose job is being deleted. */
  queuedWithoutClip(): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where({ status: HighlightTiktokPostStatus.QUEUED })
        .where((post) =>
          or(
            post.clip.some((clip) => clip.status.eq(HighlightClipStatus.DELETED)),
            post.job.some((job) => job.status.eq(HighlightJobStatus.DELETING)),
          ),
        )
        .limit(HIGHLIGHT_TIKTOK_TICK_BATCH),
    );
  }

  /** Waiting posts whose file was never held: their request died between the row and the file. */
  queuedWithoutFile(createdBefore: Date): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where({ status: HighlightTiktokPostStatus.QUEUED, heldAt: null })
        .where((post) => post.createdAt.lt(createdBefore))
        .limit(HIGHLIGHT_TIKTOK_TICK_BATCH),
    );
  }

  async openIdsWithQueued(): Promise<string[]> {
    const rows = await this.prisma.orm.public.HighlightTiktokPost.where({
      status: HighlightTiktokPostStatus.QUEUED,
    })
      .select('openId')
      .all();
    return [...new Set(rows.map((row) => row.openId))];
  }

  dueStatusChecks(now: Date): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where({ status: HighlightTiktokPostStatus.PROCESSING })
        .where((post) => post.nextAttemptAt.lte(now))
        .orderBy((post) => post.nextAttemptAt.asc())
        .limit(HIGHLIGHT_TIKTOK_TICK_BATCH),
    );
  }

  /** One replica asks TikTok about a post: the others find the next question already planned. */
  async claimStatusCheck(
    post: { id: string; generation: number },
    now: Date,
    next: Date,
  ): Promise<boolean> {
    const claimed = await this.prisma.orm.public.HighlightTiktokPost.where({
      id: post.id,
      generation: post.generation,
      status: HighlightTiktokPostStatus.PROCESSING,
    })
      .where((row) => row.nextAttemptAt.lte(now))
      .updateAndCount({ nextAttemptAt: next });
    return claimed === 1;
  }

  /**
   * Posts whose held file has no further use. An unknown outcome keeps it while TikTok may still be
   * pulling it.
   */
  releasable(now: Date): Promise<HighlightTiktokPostRow[]> {
    return this.rows(
      this.posts()
        .where({ releasedAt: null })
        .where((post) =>
          or(
            post.status.in([...HIGHLIGHT_TIKTOK_DONE_STATUSES]),
            and(
              post.status.eq(HighlightTiktokPostStatus.OUTCOME_UNKNOWN),
              or(post.pullExpiresAt.isNull(), post.pullExpiresAt.lte(now)),
            ),
          ),
        )
        .limit(HIGHLIGHT_TIKTOK_TICK_BATCH),
    );
  }

  async markReleased(postId: string, releasedAt: Date): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokPost.where({ id: postId }).updateAndCount({
      releasedAt,
    });
  }

  /** Of these posts, the ones that still have a use for a held file. */
  async unreleased(ids: readonly string[]): Promise<Set<string>> {
    const rows = await this.prisma.orm.public.HighlightTiktokPost.where({ releasedAt: null })
      .where((post) => post.id.in([...ids]))
      .select('id')
      .all();
    return new Set(rows.map((row) => row.id));
  }

  /** The other posts of a rendition that still wait for TikTok. */
  otherPendingOfRendition(renditionId: string, postId: string): Promise<number> {
    return this.prisma.orm.public.HighlightTiktokPost.where({ renditionId })
      .where((post) =>
        and(post.id.neq(postId), post.status.in([...HIGHLIGHT_TIKTOK_PENDING_STATUSES])),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** The captions of finished posts go with the job's results (the 4-hour wipe, ADR-249). */
  async blankWipedTitles(): Promise<void> {
    await this.prisma.orm.public.HighlightTiktokPost.where((post) =>
      and(
        post.releasedAt.isNotNull(),
        post.title.neq(''),
        post.job.some((job) => job.resultsWipedAt.isNotNull()),
      ),
    ).updateAndCount({ title: '' });
  }

  private posts(db: PrismaSession = this.prisma): PrismaModels['HighlightTiktokPost'] {
    return db.orm.public.HighlightTiktokPost;
  }

  private async rows(
    posts: PrismaModels['HighlightTiktokPost'],
  ): Promise<HighlightTiktokPostRow[]> {
    const rows = await posts
      .include('account', (account) => account.select('nickname'))
      .include('clip', (clip) => clip.select('status'))
      .include('job', (job) => job.select('status', 'clipsExpireAt', 'resultsWipedAt'))
      .all();
    return rows.map((row) => withRelation(withRelation(row, 'clip'), 'job'));
  }

  private async firstRow(
    posts: PrismaModels['HighlightTiktokPost'],
  ): Promise<HighlightTiktokPostRow | null> {
    const [row] = await this.rows(posts.limit(1));
    return row ?? null;
  }
}
