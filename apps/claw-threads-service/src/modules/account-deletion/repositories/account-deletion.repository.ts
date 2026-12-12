import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, PublicationCommentStatus } from '../../../generated/prisma';
import { AppConfig } from '../../../app/config/app.config';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { hashReader } from '../../publications/utilities/publication-viewer.utility';
import {
  DELETION_BATCH_SIZE,
  DELETION_MAX_BATCHES,
  DELETION_PUBLICATION_BATCH_SIZE,
} from '../constants/account-deletion.constants';
import { uniqueIds } from '../utilities/unique-ids.utility';
import { type AccountDeletionOutcome } from '../types/account-deletion.types';

/**
 * Removes everything a deleted account owns here: its Threads (public ones too, with their
 * translations, revisions, comments, reactions, format passes and Board rows), its comments, reactions,
 * votes, mentions, suggestions and views on other people's Threads, and the counters those feed.
 * Every where-clause is scoped by the event's user id (or its keyed reader hash). Every step is
 * bounded, idempotent and throws on a database failure; a repeat of the event finds nothing.
 */
@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async applyDeletion(
    userId: string,
    eventId: string,
    deletedAt: Date,
  ): Promise<AccountDeletionOutcome> {
    // The tombstone first: from here no queued work can make a Thread for this account.
    const inserted = await this.prisma.threadDeletedAccount.createMany({
      data: [{ accountHash: this.accountHash(userId), eventId, deletedAt }],
      skipDuplicates: true,
    });
    const steps = [
      () => this.removeOwnPublications(userId),
      () => this.removeReaderTraces(userId),
      () => this.removeReactions(userId),
      () => this.removeComments(userId),
      () => this.removeCommentVotesAndMentions(userId),
      () => this.removeChangeRequests(userId),
      () => this.anonymiseReports(userId),
      () => this.anonymiseSettingsActor(userId),
    ];
    let complete = true;
    for (const step of steps) {
      complete = (await step()) && complete;
    }
    return { firstTime: inserted.count > 0, complete };
  }

  /**
   * Every Thread the account owns, in any status: the rows that hang from it go with it (database
   * cascade), after the Board's did-you-mean words that only these Threads contributed.
   */
  private async removeOwnPublications(userId: string): Promise<boolean> {
    await this.prisma.threadFormatPass.deleteMany({ where: { ownerId: userId } });
    for (let batch = 0; batch < DELETION_MAX_BATCHES; batch += 1) {
      const rows = await this.prisma.threadPublication.findMany({
        where: { ownerId: userId },
        select: { id: true },
        take: DELETION_PUBLICATION_BATCH_SIZE,
      });
      if (rows.length === 0) return true;
      const ids = rows.map(({ id }) => id);
      await this.prisma.$transaction(async (transaction) => {
        await this.removeBoardWords(transaction, ids);
        await transaction.threadPublication.deleteMany({
          where: { ownerId: userId, id: { in: ids } },
        });
      });
    }
    return false;
  }

  /** The words only these Threads' index rows contributed (the same rule as `deleteDoc`). */
  private async removeBoardWords(
    transaction: Prisma.TransactionClient,
    publicationIds: string[],
  ): Promise<void> {
    await transaction.$executeRaw(Prisma.sql`
      DELETE FROM thread_board_words b
      USING (
        SELECT DISTINCT d.content_locale AS lang, w.word
        FROM thread_publication_search_docs d
        CROSS JOIN LATERAL regexp_split_to_table(d.title_norm, ' ') AS w(word)
        WHERE d.publication_id IN (${Prisma.join(publicationIds)})
      ) gone
      WHERE b.lang = gone.lang AND b.word = gone.word
        AND NOT EXISTS (
          SELECT 1
          FROM thread_publication_search_docs o
          CROSS JOIN LATERAL regexp_split_to_table(o.title_norm, ' ') AS w2(word)
          WHERE o.publication_id NOT IN (${Prisma.join(publicationIds)})
            AND o.content_locale = b.lang AND w2.word = b.word
        )`);
  }

  /**
   * The keyed hash of the account as a reader or viewer: the distinct-reader count of each Thread it
   * read goes down by one, and its counted views (30-day dedupe rows) go. The view counters stay.
   */
  private async removeReaderTraces(userId: string): Promise<boolean> {
    const readerHash = hashReader(AppConfig.get().INTER_SERVICE_AUTH_TOKEN, userId);
    for (let batch = 0; batch < DELETION_MAX_BATCHES; batch += 1) {
      const read = await this.prisma.threadPublicationReader.findMany({
        where: { readerHash },
        select: { publicationId: true },
        take: DELETION_BATCH_SIZE,
      });
      const views = await this.prisma.threadPublicationView.findMany({
        where: { viewerHash: readerHash },
        select: { id: true },
        take: DELETION_BATCH_SIZE,
      });
      if (read.length === 0 && views.length === 0) return true;
      await this.prisma.$transaction(async (transaction) => {
        if (read.length > 0) {
          const publicationIds = read.map(({ publicationId }) => publicationId);
          await transaction.threadPublicationReader.deleteMany({
            where: { readerHash, publicationId: { in: publicationIds } },
          });
          await transaction.threadPublication.updateMany({
            where: { id: { in: publicationIds } },
            data: { readerCount: { decrement: 1 } },
          });
        }
        if (views.length > 0) {
          await transaction.threadPublicationView.deleteMany({
            where: { viewerHash: readerHash, id: { in: views.map(({ id }) => id) } },
          });
        }
      });
    }
    return false;
  }

  /** Likes and dislikes of the account on other people's Threads; the Board counts are recomputed. */
  private async removeReactions(userId: string): Promise<boolean> {
    for (let batch = 0; batch < DELETION_MAX_BATCHES; batch += 1) {
      const rows = await this.prisma.threadPublicationReaction.findMany({
        where: { userId },
        select: { id: true, publicationId: true },
        take: DELETION_BATCH_SIZE,
      });
      if (rows.length === 0) return true;
      await this.prisma.$transaction(async (transaction) => {
        await transaction.threadPublicationReaction.deleteMany({
          where: { userId, id: { in: rows.map(({ id }) => id) } },
        });
        await this.recomputeBoardCounts(
          transaction,
          uniqueIds(rows.map((row) => row.publicationId)),
        );
      });
    }
    return false;
  }

  /**
   * The comments of the account on other people's Threads. A comment nobody answered is deleted
   * (its votes, mentions and reports go with it). One that others answered stays as an empty
   * placeholder (status DELETED, no text, no author, no mentions or votes), because deleting it would
   * delete their replies too (the parent link cascades): readers see "removed" and the replies keep
   * their place. Leaves go first, a pass at a time, so a chain of the account's own replies unrolls
   * to the first comment someone else wrote under.
   */
  private async removeComments(userId: string): Promise<boolean> {
    for (let batch = 0; batch < DELETION_MAX_BATCHES; batch += 1) {
      const leaves = await this.prisma.threadPublicationComment.findMany({
        where: { authorId: userId, children: { none: {} }, replies: { none: {} } },
        select: { id: true, publicationId: true },
        take: DELETION_BATCH_SIZE,
      });
      if (leaves.length === 0) break;
      await this.prisma.$transaction(async (transaction) => {
        await transaction.threadPublicationComment.deleteMany({
          where: { authorId: userId, id: { in: leaves.map(({ id }) => id) } },
        });
        await this.recomputeBoardCounts(
          transaction,
          uniqueIds(leaves.map((row) => row.publicationId)),
        );
      });
    }
    for (let batch = 0; batch < DELETION_MAX_BATCHES; batch += 1) {
      const answered = await this.prisma.threadPublicationComment.findMany({
        where: { authorId: userId },
        select: { id: true, publicationId: true },
        take: DELETION_BATCH_SIZE,
      });
      if (answered.length === 0) return true;
      const ids = answered.map(({ id }) => id);
      await this.prisma.$transaction(async (transaction) => {
        await transaction.threadPublicationCommentReaction.deleteMany({
          where: { commentId: { in: ids } },
        });
        await transaction.threadPublicationCommentMention.deleteMany({
          where: { commentId: { in: ids } },
        });
        await transaction.threadPublicationComment.updateMany({
          where: { authorId: userId, id: { in: ids } },
          data: {
            authorId: null,
            replyToUserId: null,
            status: PublicationCommentStatus.DELETED,
            content: '',
          },
        });
        await this.recomputeBoardCounts(
          transaction,
          uniqueIds(answered.map((row) => row.publicationId)),
        );
      });
    }
    return false;
  }

  /** The account's votes on comments, mentions of it, and the "replying to" pointers at it. */
  private async removeCommentVotesAndMentions(userId: string): Promise<boolean> {
    let complete = true;
    for (const step of [
      async () => {
        const rows = await this.prisma.threadPublicationCommentReaction.findMany({
          where: { userId },
          select: { id: true },
          take: DELETION_BATCH_SIZE,
        });
        await this.prisma.threadPublicationCommentReaction.deleteMany({
          where: { userId, id: { in: rows.map(({ id }) => id) } },
        });
        return rows.length;
      },
      async () => {
        const rows = await this.prisma.threadPublicationCommentMention.findMany({
          where: { userId },
          select: { commentId: true },
          take: DELETION_BATCH_SIZE,
        });
        await this.prisma.threadPublicationCommentMention.deleteMany({
          where: { userId, commentId: { in: rows.map(({ commentId }) => commentId) } },
        });
        return rows.length;
      },
      async () => {
        const rows = await this.prisma.threadPublicationComment.findMany({
          where: { replyToUserId: userId },
          select: { id: true },
          take: DELETION_BATCH_SIZE,
        });
        await this.prisma.threadPublicationComment.updateMany({
          where: { replyToUserId: userId, id: { in: rows.map(({ id }) => id) } },
          data: { replyToUserId: null },
        });
        return rows.length;
      },
    ]) {
      complete = (await this.drain(step)) && complete;
    }
    return complete;
  }

  /** Suggestions the account made on other people's Threads, decided or not. */
  private async removeChangeRequests(userId: string): Promise<boolean> {
    return this.drain(async () => {
      const rows = await this.prisma.threadPublicationChangeRequest.findMany({
        where: { requesterId: userId },
        select: { id: true },
        take: DELETION_BATCH_SIZE,
      });
      await this.prisma.threadPublicationChangeRequest.deleteMany({
        where: { requesterId: userId, id: { in: rows.map(({ id }) => id) } },
      });
      return rows.length;
    });
  }

  /**
   * Reports the account filed stay for moderation, without who filed them or what they wrote; a
   * report it moderated forgets the moderator. Reports about its own Threads and comments went with them.
   */
  private async anonymiseReports(userId: string): Promise<boolean> {
    await this.prisma.threadPublicationReport.updateMany({
      where: { reporterId: userId },
      data: { reporterId: null, details: null },
    });
    await this.prisma.threadPublicationReport.updateMany({
      where: { moderatedBy: userId },
      data: { moderatedBy: null },
    });
    return true;
  }

  /**
   * An admin who changed a setting: the registry keeps the change, not the account (the same end state as auth's
   * ON DELETE SET NULL, ADR-293). The actor columns are opaque ids with no foreign key, so they are nulled here.
   */
  private async anonymiseSettingsActor(userId: string): Promise<boolean> {
    await this.prisma.tunableSettingHistory.updateMany({
      where: { actorUserId: userId },
      data: { actorUserId: null },
    });
    await this.prisma.tunableSetting.updateMany({
      where: { updatedByUserId: userId },
      data: { updatedByUserId: null },
    });
    return true;
  }

  /** Runs `step` (it returns the rows it handled) until one comes back empty, at most the cap. */
  private async drain(step: () => Promise<number>): Promise<boolean> {
    for (let batch = 0; batch < DELETION_MAX_BATCHES; batch += 1) {
      if ((await step()) === 0) return true;
    }
    return false;
  }

  /** The Board row's like, dislike and visible-comment counts, taken from the source rows again. */
  private async recomputeBoardCounts(
    transaction: Prisma.TransactionClient,
    publicationIds: string[],
  ): Promise<void> {
    if (publicationIds.length === 0) return;
    await transaction.$executeRaw(Prisma.sql`
      UPDATE thread_publication_search_docs d SET
        like_count = (SELECT count(*) FROM thread_publication_reactions r
          WHERE r.publication_id = d.publication_id AND r.value = 'LIKE'),
        dislike_count = (SELECT count(*) FROM thread_publication_reactions r
          WHERE r.publication_id = d.publication_id AND r.value = 'DISLIKE'),
        comment_count = (SELECT count(*) FROM thread_publication_comments c
          WHERE c.publication_id = d.publication_id AND c.status = 'VISIBLE'),
        updated_at = now()
      WHERE d.publication_id IN (${Prisma.join(publicationIds)})`);
  }

  private accountHash(userId: string): string {
    return createHash('sha256').update(userId).digest('hex');
  }
}
