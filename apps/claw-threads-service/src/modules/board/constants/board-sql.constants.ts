import { sqlFragment } from '../../../infrastructure/database/prisma/sql.utility';

/**
 * The projection holds visible rows only, but a stale row must never leak, so every query also
 * joins the live visibility predicate (PUBLISHED, owner approved, safety approved, index eligible).
 */
export const VISIBLE_FROM = sqlFragment`
  thread_publication_search_docs d
  JOIN thread_publications p ON p.id = d.publication_id
    AND p.status = 'PUBLISHED'::"PublicationStatus"
  AND EXISTS (
    SELECT 1 FROM thread_publication_revisions r
    WHERE r.publication_id = p.id
      AND r.review_status = 'OWNER_APPROVED'::"RevisionReviewStatus"
      AND r.safety_status = 'APPROVED'::"PublicationSafetyStatus"
      AND r.index_eligible = true
  )`;

export const TIE_BREAK = sqlFragment`d.published_at DESC, d.slug DESC`;

/** The columns of a Board list row and their types. */
export const BOARD_ROW_COLUMNS = {
  slug: 'pg/text@1',
  ownerId: { codecId: 'pg/text@1', nullable: true },
  title: 'pg/text@1',
  excerpt: 'pg/text@1',
  contentLocale: 'pg/text@1',
  publicationType: 'pg/text@1',
  publishedAt: 'pg/timestamptz-date@1',
  readingMinutes: 'pg/int4@1',
  sourceCount: 'pg/int4@1',
  likeCount: 'pg/int4@1',
  commentCount: 'pg/int4@1',
  viewCount: 'pg/int4@1',
  viewerReaction: { codecId: 'pg/text@1', nullable: true },
} as const;

export const BOARD_SUGGEST_COLUMNS = {
  slug: 'pg/text@1',
  title: 'pg/text@1',
  publicationType: 'pg/text@1',
  contentLocale: 'pg/text@1',
  publishedAt: 'pg/timestamptz-date@1',
} as const;
