import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PublicationReactionValue } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  MAX_REPLIES_PER_ROOT,
  REPLY_PREVIEW_COUNT,
} from '../constants/publication-comments.constants';
import type {
  CommentDbClient,
  CommentPageRecords,
  CommentReactionOutcome,
  CommentReactionSummary,
  CommentReactionValue,
  CommentTally,
  CreateCommentOutcome,
  PublicationNotificationTarget,
  ReplyCursor,
  ReplyPageRecords,
} from '../types/publication-comments.types';
import {
  COMMENT_COLUMNS,
  VISIBLE_COMMENT as VISIBLE,
} from '../constants/publication-comments-select.constants';
import { readablePublicationTitle } from '../utilities/publication-readable-title.utility';
import { PUBLIC_REVISION_WHERE } from '../constants/public-revision.constants';
import { placeReply } from '../utilities/comment-placement.utility';
import { publicPublications } from '../utilities/public-publication-where.utility';

/**
 * Comment threads, comment votes and mentions (ADR-179). Every read and write goes through the one
 * public-publication predicate, so a draft, unpublished or revoked Thread has no comments to read or
 * add. Vote totals and reply counts are computed from the rows, never stored, so they cannot drift.
 */
@Injectable()
export class PublicationCommentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The publication a notification is about; null when it is not public. */
  async findPublicationTarget(slug: string): Promise<PublicationNotificationTarget | null> {
    return this.targetOf(this.prisma, slug);
  }

  /**
   * One page of top-level comments, newest first, each with its first replies (oldest first). A
   * hidden or removed top-level comment is kept only while it has a visible reply.
   */
  async findPage(
    slug: string,
    page: number,
    pageSize: number,
    viewerId: string | undefined,
  ): Promise<CommentPageRecords | null> {
    const publication = await publicPublications(this.prisma.orm.public, slug).select('id').first();
    if (!publication) return null;
    const conversations = (): ReturnType<PrismaModels['ThreadPublicationComment']['where']> =>
      this.prisma.orm.public.ThreadPublicationComment.where({
        publicationId: publication.id,
        rootId: null,
      }).where((comment) =>
        or(comment.status.eq(VISIBLE), comment.replies.some({ status: VISIBLE })),
      );
    const [total, commentTotal, roots] = await Promise.all([
      conversations()
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
      this.prisma.orm.public.ThreadPublicationComment.where({
        publicationId: publication.id,
        status: VISIBLE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
      conversations()
        .select(...COMMENT_COLUMNS)
        .include('mentions', (mentions) =>
          mentions.select('username').orderBy((mention) => mention.username.asc()),
        )
        .include('parent', (parent) => parent.select('status'))
        .include('replies', (replies) =>
          replies
            .where({ status: VISIBLE })
            .select(...COMMENT_COLUMNS)
            .include('mentions', (mentions) =>
              mentions.select('username').orderBy((mention) => mention.username.asc()),
            )
            .include('parent', (parent) => parent.select('status'))
            .orderBy([(reply) => reply.createdAt.asc(), (reply) => reply.id.asc()])
            .limit(REPLY_PREVIEW_COUNT + 1),
        )
        .orderBy([(comment) => comment.createdAt.desc(), (comment) => comment.id.desc()])
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .all(),
    ]);
    const ids = roots.flatMap((root) => [root.id, ...root.replies.map(({ id }) => id)]);
    const [tallies, replyCounts] = await Promise.all([
      this.tallies(ids, viewerId),
      this.replyCounts(roots.map(({ id }) => id)),
    ]);
    return { total, commentTotal, roots, tallies, replyCounts };
  }

  /** Where a visible comment lives: its own id and the root of its conversation. null when it is gone. */
  async findCommentLocation(
    slug: string,
    commentId: string,
  ): Promise<{ id: string; rootId: string } | null> {
    const publication = await publicPublications(this.prisma.orm.public, slug).select('id').first();
    if (!publication) return null;
    const comment = await this.prisma.orm.public.ThreadPublicationComment.where({
      id: commentId,
      publicationId: publication.id,
      status: VISIBLE,
    })
      .select('id', 'rootId')
      .first();
    return comment ? { id: comment.id, rootId: comment.rootId ?? comment.id } : null;
  }

  /** Replies of one conversation after `cursor`, oldest first. null when the conversation is not here. */
  async findReplies(
    slug: string,
    rootId: string,
    cursor: ReplyCursor | null,
    limit: number,
    viewerId: string | undefined,
  ): Promise<ReplyPageRecords | null> {
    const publication = await publicPublications(this.prisma.orm.public, slug).select('id').first();
    if (!publication) return null;
    const root = await this.prisma.orm.public.ThreadPublicationComment.where({
      id: rootId,
      publicationId: publication.id,
      rootId: null,
    })
      .select('id')
      .first();
    if (!root) return null;
    const rows = await this.prisma.orm.public.ThreadPublicationComment.select(...COMMENT_COLUMNS)
      .include('mentions', (mentions) =>
        mentions.select('username').orderBy((mention) => mention.username.asc()),
      )
      .include('parent', (parent) => parent.select('status'))
      .where({ rootId, status: VISIBLE })
      .with((query) =>
        cursor
          ? query.where((comment) =>
              or(
                comment.createdAt.gt(cursor.createdAt),
                and(comment.createdAt.eq(cursor.createdAt), comment.id.gt(cursor.id)),
              ),
            )
          : query,
      )
      .orderBy([(comment) => comment.createdAt.asc(), (comment) => comment.id.asc()])
      .limit(limit + 1)
      .all();
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return {
      rows: page,
      hasMore,
      tallies: await this.tallies(
        page.map(({ id }) => id),
        viewerId,
      ),
    };
  }

  /**
   * Adds a comment or a reply. The reply's parent must be a VISIBLE comment of this publication; its
   * root is derived from that parent, never from the client. The conversation's root row is locked
   * first so concurrent replies see the real count and the per-root cap holds.
   */
  async createComment(
    slug: string,
    authorId: string,
    input: { content: string; parentId?: string | undefined },
    mentions: ReadonlyArray<{ userId: string; username: string }>,
  ): Promise<CreateCommentOutcome> {
    return this.prisma.transaction(async (tx) => {
      const target = await this.targetOf(tx, slug);
      if (!target) return { kind: 'PUBLICATION_NOT_FOUND' };

      let placement: ReturnType<typeof placeReply> = null;
      if (input.parentId !== undefined) {
        const parent = await tx.orm.public.ThreadPublicationComment.where({
          id: input.parentId,
          publicationId: target.id,
        })
          .select('id', 'publicationId', 'rootId', 'authorId', 'status')
          .first();
        placement = placeReply(parent, target.id);
        if (!placement) return { kind: 'PARENT_NOT_FOUND' };
        await tx.query(
          tx.raw
            .sql`SELECT id FROM thread_publication_comments WHERE id = ${placement.rootId} FOR UPDATE`
            .returnsRow({ id: 'pg/text@1' })
            .build(),
        );
        const replies = (
          await tx.orm.public.ThreadPublicationComment.where({
            rootId: placement.rootId,
          }).aggregate((agg) => ({ total: agg.count() }))
        ).total;
        if (replies >= MAX_REPLIES_PER_ROOT) return { kind: 'REPLY_LIMIT' };
      }

      const comment = await tx.orm.public.ThreadPublicationComment.select(...COMMENT_COLUMNS)
        .include('mentions', (names) =>
          names.select('username').orderBy((mention) => mention.username.asc()),
        )
        .include('parent', (parent) => parent.select('status'))
        .create({
          publicationId: target.id,
          authorId,
          content: input.content,
          parentId: placement?.parentId ?? null,
          rootId: placement?.rootId ?? null,
          replyToUserId: placement?.replyToUserId ?? null,
          // The ORM refuses a nested create of no rows, so the relation is left out then.
          ...(mentions.length > 0 && {
            mentions: (relation) =>
              relation.create(mentions.map(({ userId, username }) => ({ userId, username }))),
          }),
        });
      return {
        kind: 'CREATED',
        comment,
        publication: target,
        replyToAuthorId: placement?.replyToUserId ?? null,
      };
    });
  }

  /** One vote per person per comment, changed in place. Totals are read in the same transaction. */
  async setCommentReaction(
    slug: string,
    commentId: string,
    userId: string,
    value: CommentReactionValue,
  ): Promise<CommentReactionOutcome | null> {
    return this.prisma.transaction(async (tx) => {
      const found = await this.findVoteTarget(tx, slug, commentId);
      if (!found) return null;
      await tx.orm.public.ThreadPublicationCommentReaction.upsert({
        create: { commentId, userId, value },
        update: { value },
        conflictOn: ['commentId', 'userId'],
      });
      return { ...found, summary: await this.summary(tx, commentId, value) };
    });
  }

  async removeCommentReaction(
    slug: string,
    commentId: string,
    userId: string,
  ): Promise<CommentReactionOutcome | null> {
    return this.prisma.transaction(async (tx) => {
      const found = await this.findVoteTarget(tx, slug, commentId);
      if (!found) return null;
      await tx.orm.public.ThreadPublicationCommentReaction.where({
        commentId,
        userId,
      }).deleteAndCount();
      return { ...found, summary: await this.summary(tx, commentId, null) };
    });
  }

  private async findVoteTarget(
    tx: CommentDbClient,
    slug: string,
    commentId: string,
  ): Promise<Omit<CommentReactionOutcome, 'summary'> | null> {
    const publication = await this.targetOf(tx, slug);
    if (!publication) return null;
    const comment = await tx.orm.public.ThreadPublicationComment.where({
      id: commentId,
      publicationId: publication.id,
      status: VISIBLE,
    })
      .select('id', 'authorId', 'content')
      .first();
    return comment ? { publication, comment } : null;
  }

  private async summary(
    db: CommentDbClient,
    commentId: string,
    viewerReaction: CommentReactionValue | null,
  ): Promise<CommentReactionSummary> {
    const [likes, dislikes] = await Promise.all([
      db.orm.public.ThreadPublicationCommentReaction.where({
        commentId,
        value: PublicationReactionValue.LIKE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      db.orm.public.ThreadPublicationCommentReaction.where({
        commentId,
        value: PublicationReactionValue.DISLIKE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
    ]);
    return { likes, dislikes, viewerReaction };
  }

  private async targetOf(
    db: CommentDbClient,
    slug: string,
  ): Promise<PublicationNotificationTarget | null> {
    const publication = await publicPublications(db.orm.public, slug)
      .select('id', 'slug', 'ownerId')
      .include('revisions', (revisions) =>
        revisions
          .where(PUBLIC_REVISION_WHERE)
          .select('title', 'content')
          .orderBy((revision) => revision.revision.desc())
          .limit(1),
      )
      .first();
    return publication
      ? {
          id: publication.id,
          slug: publication.slug,
          ownerId: publication.ownerId,
          title: readablePublicationTitle(
            publication.revisions[0]?.title ?? '',
            publication.revisions[0]?.content,
          ),
        }
      : null;
  }

  private async tallies(
    commentIds: readonly string[],
    viewerId: string | undefined,
  ): Promise<Map<string, CommentTally>> {
    const result = new Map<string, CommentTally>();
    if (commentIds.length === 0) return result;
    const [grouped, mine] = await Promise.all([
      this.prisma.orm.public.ThreadPublicationCommentReaction.where((reaction) =>
        reaction.commentId.in([...commentIds]),
      )
        .groupBy('commentId', 'value')
        .aggregate((agg) => ({ total: agg.count() })),
      viewerId === undefined
        ? Promise.resolve([])
        : this.prisma.orm.public.ThreadPublicationCommentReaction.where({ userId: viewerId })
            .where((reaction) => reaction.commentId.in([...commentIds]))
            .select('commentId', 'value')
            .all(),
    ]);
    for (const id of commentIds) result.set(id, { likes: 0, dislikes: 0, viewerReaction: null });
    for (const row of grouped) {
      const tally = result.get(row.commentId);
      if (!tally) continue;
      if (row.value === PublicationReactionValue.LIKE) tally.likes = row.total;
      else tally.dislikes = row.total;
    }
    for (const row of mine) {
      const tally = result.get(row.commentId);
      if (tally) tally.viewerReaction = row.value;
    }
    return result;
  }

  private async replyCounts(rootIds: readonly string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (rootIds.length === 0) return counts;
    const grouped = await this.prisma.orm.public.ThreadPublicationComment.where((comment) =>
      and(comment.rootId.in([...rootIds]), comment.status.eq(VISIBLE)),
    )
      .groupBy('rootId')
      .aggregate((agg) => ({ total: agg.count() }));
    for (const row of grouped) {
      if (row.rootId !== null) counts.set(row.rootId, row.total);
    }
    return counts;
  }
}
