import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { resolvePublicationTitle } from '../../publications/utilities/publication-readable-title.utility';
import { PublicationCommentStatus, PublicationReactionValue } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { timestamptzParam } from '../../../infrastructure/database/prisma/sql.utility';
import { BOARD_CONTENT_SCHEMA, BOARD_VISIBLE_REVISION } from '../constants/board-index.constants';
import { visiblePublications } from '../../publications/utilities/public-publication-where.utility';
import type {
  BoardChangedPublication,
  BoardIndexDoc,
  BoardIndexSource,
  BoardIndexStore,
  BoardReconcileCursor,
} from '../types/board-index.types';

@Injectable()
export class BoardIndexRepository implements BoardIndexStore {
  constructor(private readonly prisma: PrismaService) {}

  /** The publication's current visible revision with its counts, or null when it is not visible. */
  async loadVisibleSource(publicationId: string): Promise<BoardIndexSource | null> {
    const publication = await visiblePublications(this.prisma.orm.public)
      .where({ id: publicationId })
      .select('id', 'slug', 'contentLocale', 'publicationType', 'publishedAt', 'viewCount')
      .include('revisions', (revisions) =>
        revisions
          .where(BOARD_VISIBLE_REVISION)
          .select('title', 'content')
          .orderBy((revision) => revision.revision.desc())
          .limit(1),
      )
      .first();
    const revision = publication?.revisions[0];
    const content = BOARD_CONTENT_SCHEMA.safeParse(revision?.content);
    if (!publication?.publishedAt || !revision || !content.success) return null;
    const [likeCount, dislikeCount, commentCount] = await Promise.all([
      this.prisma.orm.public.ThreadPublicationReaction.where({
        publicationId,
        value: PublicationReactionValue.LIKE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.ThreadPublicationReaction.where({
        publicationId,
        value: PublicationReactionValue.DISLIKE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
      this.prisma.orm.public.ThreadPublicationComment.where({
        publicationId,
        status: PublicationCommentStatus.VISIBLE,
      })
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total),
    ]);
    return {
      publicationId: publication.id,
      slug: publication.slug,
      contentLocale: publication.contentLocale,
      publicationType: publication.publicationType,
      publishedAt: publication.publishedAt,
      viewCount: publication.viewCount,
      title: resolvePublicationTitle(revision.title, revision.content),
      markdown: content.data.markdown,
      sourceCount: content.data.citations.length,
      likeCount,
      dislikeCount,
      commentCount,
    };
  }

  /** The publication id behind a public slug, or null for an unknown slug. */
  async findIdBySlug(slug: string): Promise<string | null> {
    const row = await this.prisma.orm.public.ThreadPublication.where({ slug }).select('id').first();
    return row?.id ?? null;
  }

  /**
   * The vector holds the exact words ('simple', what queries are parsed with) and the locale's stems,
   * so both `qubits` and `qubit` find an English article that says `qubits`.
   */
  async upsertDoc(doc: BoardIndexDoc): Promise<void> {
    const searchable = `${doc.titleNorm} ${doc.bodyNorm}`;
    await this.prisma.execute(
      this.prisma.raw.sql`
      INSERT INTO thread_publication_search_docs (
        publication_id, slug, content_locale, publication_type, title, excerpt, title_norm, body_norm,
        reading_minutes, source_count, like_count, dislike_count, comment_count, view_count,
        published_at, tsv, doc_version, updated_at
      ) VALUES (
        ${doc.publicationId}, ${doc.slug}, ${doc.contentLocale}, ${doc.publicationType}, ${doc.title},
        ${doc.excerpt}, ${doc.titleNorm}, ${doc.bodyNorm}, ${doc.readingMinutes}, ${doc.sourceCount},
        ${doc.likeCount}, ${doc.dislikeCount}, ${doc.commentCount}, ${doc.viewCount}, ${timestamptzParam(doc.publishedAt)},
        setweight(to_tsvector('simple'::regconfig, ${doc.titleNorm}), 'A') ||
          setweight(to_tsvector(${doc.textSearchConfig}::regconfig, ${doc.titleNorm}), 'A') ||
          setweight(to_tsvector('simple'::regconfig, ${searchable}), 'B') ||
          setweight(to_tsvector(${doc.textSearchConfig}::regconfig, ${searchable}), 'B'),
        ${doc.formatVersion}, now()
      )
      ON CONFLICT (publication_id) DO UPDATE SET
        slug = EXCLUDED.slug, content_locale = EXCLUDED.content_locale,
        publication_type = EXCLUDED.publication_type, title = EXCLUDED.title, excerpt = EXCLUDED.excerpt,
        title_norm = EXCLUDED.title_norm, body_norm = EXCLUDED.body_norm,
        reading_minutes = EXCLUDED.reading_minutes, source_count = EXCLUDED.source_count,
        like_count = EXCLUDED.like_count, dislike_count = EXCLUDED.dislike_count,
        comment_count = EXCLUDED.comment_count, view_count = EXCLUDED.view_count,
        published_at = EXCLUDED.published_at, tsv = EXCLUDED.tsv,
        doc_version = EXCLUDED.doc_version, updated_at = now()
    `
        .affectedCount()
        .build(),
    );
  }

  /**
   * Removes the doc and, in the same transaction, the did-you-mean words only this doc contributed,
   * so a taken-down or unpublished Thread cannot be echoed back as a suggestion while the periodic
   * dictionary rebuild has not run yet.
   */
  async deleteDoc(publicationId: string): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`
        DELETE FROM thread_board_words b
        USING (
          SELECT DISTINCT d.content_locale AS lang, w.word
          FROM thread_publication_search_docs d
          CROSS JOIN LATERAL regexp_split_to_table(d.title_norm, ' ') AS w(word)
          WHERE d.publication_id = ${publicationId}
        ) gone
        WHERE b.lang = gone.lang AND b.word = gone.word
          AND NOT EXISTS (
            SELECT 1
            FROM thread_publication_search_docs o
            CROSS JOIN LATERAL regexp_split_to_table(o.title_norm, ' ') AS w2(word)
            WHERE o.publication_id <> ${publicationId}
              AND o.content_locale = b.lang AND w2.word = b.word
          )`
          .affectedCount()
          .build(),
      );
      const removed = await tx.orm.public.ThreadPublicationSearchDoc.where({
        publicationId,
      }).deleteAndCount();
      return removed > 0;
    });
  }

  /** Visible publications changed after the cursor, oldest first (keyset on updatedAt, id). */
  async findChangedSince(
    cursor: BoardReconcileCursor,
    limit: number,
  ): Promise<BoardChangedPublication[]> {
    return visiblePublications(this.prisma.orm.public)
      .where((publication) =>
        or(
          publication.updatedAt.gt(cursor.updatedAt),
          and(publication.updatedAt.eq(cursor.updatedAt), publication.id.gt(cursor.id)),
        ),
      )
      .select('id', 'updatedAt')
      .orderBy([
        (publication) => publication.updatedAt.asc(),
        (publication) => publication.id.asc(),
      ])
      .limit(limit)
      .all();
  }

  /**
   * Looks at the `scanLimit` oldest rows idle since `before`. Rows whose view, like, dislike or visible
   * comment count drifted from the source are returned for a full re-sync; the others are only touched
   * (updated_at), which rotates the scan through the table without rewriting their body or vector.
   */
  async findStaleDocIds(before: Date, scanLimit: number): Promise<string[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      WITH candidates AS (
        SELECT d.publication_id,
          (d.view_count <> p.view_count
            OR d.like_count <> (SELECT count(*) FROM thread_publication_reactions r
                 WHERE r.publication_id = d.publication_id AND r.value = 'LIKE')
            OR d.dislike_count <> (SELECT count(*) FROM thread_publication_reactions r
                 WHERE r.publication_id = d.publication_id AND r.value = 'DISLIKE')
            OR d.comment_count <> (SELECT count(*) FROM thread_publication_comments c
                 WHERE c.publication_id = d.publication_id AND c.status = 'VISIBLE')) AS changed
        FROM thread_publication_search_docs d
        JOIN thread_publications p ON p.id = d.publication_id
        WHERE d.updated_at < ${timestamptzParam(before)}
        ORDER BY d.updated_at ASC
        LIMIT ${scanLimit}
      ), touched AS (
        UPDATE thread_publication_search_docs SET updated_at = now()
        WHERE publication_id IN (SELECT publication_id FROM candidates WHERE NOT changed)
        RETURNING 1
      )
      SELECT publication_id FROM candidates WHERE changed
    `
        .returnsRow({ publication_id: 'pg/text@1' })
        .build(),
    );
    return rows.map((row) => row.publication_id);
  }

  /** Index rows written with an older text format than `version`. */
  async findOutdatedDocIds(version: number, limit: number): Promise<string[]> {
    const rows = await this.prisma.orm.public.ThreadPublicationSearchDoc.where((doc) =>
      doc.docVersion.lt(version),
    )
      .select('publicationId')
      .orderBy((doc) => doc.updatedAt.asc())
      .limit(limit)
      .all();
    return rows.map((row) => row.publicationId);
  }

  /** Index rows whose publication no longer passes the visibility predicate. */
  async findInvisibleDocIds(limit: number): Promise<string[]> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT d.publication_id FROM thread_publication_search_docs d
      JOIN thread_publications p ON p.id = d.publication_id
      WHERE p.status <> 'PUBLISHED'
         OR NOT EXISTS (
           SELECT 1 FROM thread_publication_revisions r
           WHERE r.publication_id = p.id AND r.review_status = 'OWNER_APPROVED'
             AND r.safety_status = 'APPROVED' AND r.index_eligible = true)
      LIMIT ${limit}
    `
        .returnsRow({ publication_id: 'pg/text@1' })
        .build(),
    );
    return rows.map((row) => row.publication_id);
  }
}
