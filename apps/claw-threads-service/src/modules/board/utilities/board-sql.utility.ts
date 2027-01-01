import type { SqlQueryPlan } from '@prisma/orm-family-sql/relational-core/plan';
import { EMPTY_SQL, sqlTag } from '../../../infrastructure/database/prisma/constants/sql.constants';
import {
  joinWithAnd,
  sqlFragment,
  textArray,
} from '../../../infrastructure/database/prisma/sql.utility';
import type { SqlFragment } from '../../../infrastructure/database/prisma/types/sql.types';
import {
  BOARD_ALL,
  BOARD_DID_YOU_MEAN_MAX_WORD_LENGTH,
  BOARD_DID_YOU_MEAN_MIN_SIMILARITY,
  BOARD_DID_YOU_MEAN_SHORT_MIN_SIMILARITY,
  BOARD_DID_YOU_MEAN_SHORT_WORD_MAX_LENGTH,
  BOARD_SIMILARITY_THRESHOLD,
  BOARD_SUGGEST_LIMIT,
  BOARD_SUGGEST_TOTAL_CAP,
  BOARD_TRIGRAM_MIN_LENGTH,
  BOARD_TRIGRAM_WEIGHT,
  BOARD_TS_CONFIG,
  BOARD_WORD_SIMILARITY_THRESHOLD,
} from '../constants/board.constants';
import {
  BOARD_ROW_COLUMNS,
  BOARD_SUGGEST_COLUMNS,
  TIE_BREAK,
  VISIBLE_FROM,
} from '../constants/board-sql.constants';
import type {
  BoardCountRow,
  BoardFilters,
  BoardListDbRow,
  BoardListParams,
  BoardMatchMode,
  BoardSort,
  BoardSuggestRow,
  BoardTokenCorrection,
} from '../types/board.types';
import { charCount, escapeLike } from './board-text.utility';

/**
 * plainto_tsquery, not websearch_to_tsquery: user text is words, never operators, so a leading '-',
 * quotes or the word OR cannot exclude or re-shape a search (B-05).
 */
function tsQuery(q: string): SqlFragment {
  return sqlFragment`plainto_tsquery(${BOARD_TS_CONFIG}::regconfig, ${q})`;
}

function titleScore(q: string): SqlFragment {
  return sqlFragment`GREATEST(similarity(d.title_norm, ${q}), word_similarity(${q}, d.title_norm))`;
}

/** Relevance: full-text rank plus weighted trigram similarity of the title. */
export function relevanceScore(q: string): SqlFragment {
  return sqlFragment`(ts_rank_cd(d.tsv, ${tsQuery(q)}) + ${BOARD_TRIGRAM_WEIGHT}::float8 * ${titleScore(q)})`;
}

function filterClauses(filters: BoardFilters): SqlFragment[] {
  const clauses: SqlFragment[] = [];
  if (filters.lang !== BOARD_ALL) clauses.push(sqlFragment`d.content_locale = ${filters.lang}`);
  if (filters.type !== BOARD_ALL) clauses.push(sqlFragment`d.publication_type = ${filters.type}`);
  return clauses;
}

/** True when the text is too short for trigram matching to be useful or indexable. */
export function isShortQuery(q: string): boolean {
  return charCount(q) < BOARD_TRIGRAM_MIN_LENGTH;
}

/**
 * Every arm is indexable: tsv (GIN), LIKE (trigram GIN for 3+ characters, or the text_pattern_ops btree
 * for a prefix), `%` and `<%` (trigram GIN, thresholds set per transaction by the repository).
 * A short text uses full-text plus prefix only; the list may also look inside the title because a
 * submitted search is rare and bounded, but a keystroke suggestion never scans.
 */
function matchClause(q: string, mode: BoardMatchMode): SqlFragment {
  const escaped = escapeLike(q);
  const prefix = `${escaped}%`;
  if (isShortQuery(q)) {
    const inside = mode === 'list' ? `%${escaped}%` : prefix;
    return sqlFragment`(
      d.tsv @@ ${tsQuery(q)}
      OR d.title_norm LIKE ${inside} ESCAPE '\\'
    )`;
  }
  return sqlFragment`(
    d.tsv @@ ${tsQuery(q)}
    OR d.title_norm LIKE ${`%${escaped}%`} ESCAPE '\\'
    OR d.title_norm % ${q}
    OR ${q} <% d.title_norm
  )`;
}

export function buildWhere(filters: BoardFilters, mode: BoardMatchMode = 'list'): SqlFragment {
  const clauses = filterClauses(filters);
  if (filters.q) clauses.push(matchClause(filters.q, mode));
  return clauses.length > 0 ? sqlFragment`WHERE ${joinWithAnd(clauses)}` : EMPTY_SQL;
}

export function buildOrderBy(sort: BoardSort, q: string): SqlFragment {
  if (q && sort === 'latest') return sqlFragment`ORDER BY ${relevanceScore(q)} DESC, ${TIE_BREAK}`;
  switch (sort) {
    case 'trending':
      // Stored score (BoardMaintenanceService) so a btree can serve the order.
      return sqlFragment`ORDER BY d.trending_score DESC, ${TIE_BREAK}`;
    case 'discussed':
      return sqlFragment`ORDER BY d.comment_count DESC, ${TIE_BREAK}`;
    case 'liked':
      return sqlFragment`ORDER BY d.like_count DESC, ${TIE_BREAK}`;
    default:
      return sqlFragment`ORDER BY ${TIE_BREAK}`;
  }
}

function viewerReactionColumn(userId: string | null): SqlFragment {
  return userId === null
    ? sqlFragment`NULL::text AS "viewerReaction"`
    : sqlFragment`rx.value::text AS "viewerReaction"`;
}

function viewerReactionJoin(userId: string | null): SqlFragment {
  return userId === null
    ? EMPTY_SQL
    : sqlFragment`LEFT JOIN thread_publication_reactions rx
      ON rx.publication_id = d.publication_id AND rx.user_id = ${userId}`;
}

export function buildListQuery(params: BoardListParams): SqlQueryPlan<BoardListDbRow> {
  const offset = (params.page - 1) * params.limit;
  return sqlTag`
    SELECT d.slug, p.owner_id AS "ownerId", d.title, d.excerpt, d.content_locale AS "contentLocale",
      d.publication_type AS "publicationType", d.published_at AS "publishedAt",
      d.reading_minutes AS "readingMinutes", d.source_count AS "sourceCount",
      d.like_count AS "likeCount", d.comment_count AS "commentCount", d.view_count AS "viewCount",
      ${viewerReactionColumn(params.userId)}
    FROM ${VISIBLE_FROM}
    ${viewerReactionJoin(params.userId)}
    ${buildWhere(params)}
    ${buildOrderBy(params.sort, params.q)}
    LIMIT ${params.limit} OFFSET ${offset}`
    .returnsRow(BOARD_ROW_COLUMNS)
    .build();
}

export function buildCountQuery(filters: BoardFilters): SqlQueryPlan<BoardCountRow> {
  return sqlTag`SELECT count(*)::int AS total FROM ${VISIBLE_FROM} ${buildWhere(filters)}`
    .returnsRow({ total: 'pg/int4@1' })
    .build();
}

/** Title-first candidates: word-start prefix, trigram and full-text matches, prefix hits first. */
export function buildSuggestQuery(q: string, lang: string): SqlQueryPlan<BoardSuggestRow> {
  const filters: BoardFilters = { q, lang, type: BOARD_ALL };
  const escaped = escapeLike(q);
  return sqlTag`
    SELECT d.slug, d.title, d.publication_type AS "publicationType",
      d.content_locale AS "contentLocale", d.published_at AS "publishedAt"
    FROM ${VISIBLE_FROM}
    ${buildWhere(filters, 'suggest')}
    ORDER BY (d.title_norm LIKE ${`${escaped}%`} ESCAPE '\\' OR d.title_norm LIKE ${`% ${escaped}%`} ESCAPE '\\') DESC,
      ${relevanceScore(q)} DESC, ${TIE_BREAK}
    LIMIT ${BOARD_SUGGEST_LIMIT}`
    .returnsRow(BOARD_SUGGEST_COLUMNS)
    .build();
}

/** Counts matches but stops after the cap, so a broad query stays cheap. */
export function buildSuggestCountQuery(q: string, lang: string): SqlQueryPlan<BoardCountRow> {
  const filters: BoardFilters = { q, lang, type: BOARD_ALL };
  return sqlTag`
    SELECT count(*)::int AS total FROM (
      SELECT 1 FROM ${VISIBLE_FROM} ${buildWhere(filters, 'suggest')} LIMIT ${BOARD_SUGGEST_TOTAL_CAP + 1}
    ) capped`
    .returnsRow({ total: 'pg/int4@1' })
    .build();
}

/** Sets the trigram operator thresholds for the current transaction only. */
export function buildThresholdQuery(): SqlQueryPlan<{ similarity: string; word: string }> {
  return sqlTag`SELECT
    set_config('pg_trgm.similarity_threshold', ${String(BOARD_SIMILARITY_THRESHOLD)}, true) AS similarity,
    set_config('pg_trgm.word_similarity_threshold', ${String(BOARD_WORD_SIMILARITY_THRESHOLD)}, true) AS word`
    .returnsRow({ similarity: 'pg/text@1', word: 'pg/text@1' })
    .build();
}

/**
 * Closest dictionary word per query word. `%` lets the trigram GIN index pick candidates; the explicit
 * similarity floor keeps the result identical to the old per-request scan.
 */
export function buildDidYouMeanQuery(
  tokens: readonly string[],
  lang: string,
): SqlQueryPlan<BoardTokenCorrection> {
  const langClause = lang !== BOARD_ALL ? sqlFragment`AND w.lang = ${lang}` : EMPTY_SQL;
  return sqlTag`
    SELECT t.token AS token, v.word AS word
    FROM unnest(${textArray(tokens)}::text[]) AS t(token)
    CROSS JOIN LATERAL (
      SELECT w.word
      FROM thread_board_words w
      WHERE (
          (w.word % t.token
            AND similarity(w.word, t.token) >= ${BOARD_DID_YOU_MEAN_MIN_SIMILARITY}::float8)
          OR (char_length(t.token) <= ${BOARD_DID_YOU_MEAN_SHORT_WORD_MAX_LENGTH}
            AND left(w.word, 1) = left(t.token, 1)
            AND similarity(w.word, t.token) >= ${BOARD_DID_YOU_MEAN_SHORT_MIN_SIMILARITY}::float8)
        )
        AND char_length(w.word) <= ${BOARD_DID_YOU_MEAN_MAX_WORD_LENGTH}
        ${langClause}
      ORDER BY similarity(w.word, t.token) DESC, w.freq DESC, w.word ASC
      LIMIT 1
    ) v`
    .returnsRow({ token: 'pg/text@1', word: 'pg/text@1' })
    .build();
}
