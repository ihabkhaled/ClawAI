import { describe, expect, it } from 'vitest';

import {
  BOARD_DID_YOU_MEAN_MIN_SIMILARITY,
  BOARD_DID_YOU_MEAN_SHORT_MIN_SIMILARITY,
  BOARD_DID_YOU_MEAN_SHORT_WORD_MAX_LENGTH,
} from '../constants/board.constants';
import {
  buildCountQuery,
  buildDidYouMeanQuery,
  buildListQuery,
  buildOrderBy,
  buildSuggestCountQuery,
  buildSuggestQuery,
  buildThresholdQuery,
  isShortQuery,
} from '../utilities/board-sql.utility';
import { renderSql } from '../../../infrastructure/database/prisma/__tests__/support/render-sql.helper';

const base = {
  q: '',
  lang: 'all',
  type: 'all',
  sort: 'latest' as const,
  page: 1,
  limit: 12,
  userId: 'u1',
};

describe('board SQL builders', () => {
  it('lists with the visibility predicate and parameterises the user', () => {
    const query = renderSql(buildListQuery(base));
    expect(query.sql).toContain("p.status = 'PUBLISHED'");
    expect(query.sql).toContain("r.review_status = 'OWNER_APPROVED'");
    expect(query.sql).toContain('index_eligible = true');
    expect(query.sql).not.toContain('WHERE d.');
    expect(query.values).toEqual(['u1', 12, 0]);
  });

  it('lists for a guest with the same predicate, no reaction join and a null viewer column', () => {
    const query = renderSql(buildListQuery({ ...base, userId: null }));
    expect(query.sql).toContain("p.status = 'PUBLISHED'");
    expect(query.sql).toContain("r.review_status = 'OWNER_APPROVED'");
    expect(query.sql).toContain('index_eligible = true');
    expect(query.sql).not.toContain('thread_publication_reactions');
    expect(query.sql).toContain('NULL::text AS "viewerReaction"');
    expect(query.values).toEqual([12, 0]);
  });

  it('applies filters and offset as parameters', () => {
    const query = renderSql(
      buildListQuery({ ...base, lang: 'fr', type: 'guide', page: 3, limit: 24 }),
    );
    expect(query.sql).toContain('d.content_locale = $');
    expect(query.sql).toContain('d.publication_type = $');
    expect(query.values).toEqual(['u1', 'fr', 'guide', 24, 48]);
  });

  it('never inlines user text and escapes LIKE wildcards', () => {
    const query = renderSql(buildCountQuery({ q: "50%_'; drop", lang: 'all', type: 'all' }));
    expect(query.sql).not.toContain('drop');
    expect(query.values).toContain("50%_'; drop");
    expect(query.values).toContain("%50\\%\\_'; drop%");
    expect(query.sql).toContain("ESCAPE '\\'");
  });

  it('ranks by relevance when searching on latest, with a stable tie-break', () => {
    const order = renderSql(buildOrderBy('latest', 'x'));
    expect(order.sql).toContain('ts_rank_cd');
    expect(order.sql).toContain('d.published_at DESC, d.slug DESC');
    expect(renderSql(buildOrderBy('latest', '')).sql).toBe(
      'ORDER BY d.published_at DESC, d.slug DESC',
    );
  });

  it('orders by each metric', () => {
    expect(renderSql(buildOrderBy('liked', '')).sql).toContain('d.like_count DESC');
    expect(renderSql(buildOrderBy('discussed', '')).sql).toContain('d.comment_count DESC');
    expect(renderSql(buildOrderBy('trending', '')).sql).toContain('d.trending_score DESC');
    expect(renderSql(buildOrderBy('trending', '')).sql).not.toContain('POWER');
    expect(renderSql(buildOrderBy('trending', '')).sql).toContain('d.slug DESC');
  });

  it('suggest is limited to 10 and the count is capped', () => {
    const suggest = renderSql(buildSuggestQuery('ab', 'en'));
    expect(suggest.values).toContain(10);
    expect(suggest.values).toContain('en');
    expect(renderSql(buildSuggestCountQuery('ab', 'all')).values).toContain(101);
  });

  it('searches with indexable operators, not similarity function calls (D-P1)', () => {
    const where = renderSql(buildCountQuery({ q: 'quantum', lang: 'all', type: 'all' })).sql;
    expect(where).toContain('d.title_norm % ');
    expect(where).toContain('<% d.title_norm');
    expect(where).not.toMatch(/similarity(.*)s*>=/);
    expect(where).toContain('LIKE');
  });

  it('parses user text as words, never as websearch operators (B-05)', () => {
    const sql = renderSql(buildCountQuery({ q: '-vector "or" x', lang: 'all', type: 'all' }));
    expect(sql.sql).toContain('plainto_tsquery');
    expect(sql.sql).not.toContain('websearch_to_tsquery');
    expect(sql.values).toContain('-vector "or" x');
  });

  it('runs only a prefix arm for suggestions shorter than 3 characters (D-P2)', () => {
    expect(isShortQuery('ab')).toBe(true);
    expect(isShortQuery('abc')).toBe(false);
    expect(isShortQuery('免疫')).toBe(true);
    const suggest = renderSql(buildSuggestCountQuery('ku', 'all'));
    expect(suggest.sql).not.toContain('<%');
    expect(suggest.sql).not.toContain('d.title_norm % ');
    expect(suggest.values).toContain('ku%');
    expect(suggest.values).not.toContain('%ku%');
    expect(renderSql(buildSuggestQuery('ku', 'all')).sql).not.toContain('<%');
  });

  it('the list may look inside a short title, suggestions never do', () => {
    expect(renderSql(buildCountQuery({ q: 'ku', lang: 'all', type: 'all' })).values).toContain(
      '%ku%',
    );
  });

  it('keeps the trigram arms for 3+ characters, including suggestions', () => {
    const suggest = renderSql(buildSuggestCountQuery('kub', 'all'));
    expect(suggest.sql).toContain('<% d.title_norm');
    expect(suggest.values).toContain('%kub%');
  });

  it('sets both trigram thresholds locally to the transaction', () => {
    const query = renderSql(buildThresholdQuery());
    expect(query.sql).toContain("set_config('pg_trgm.similarity_threshold'");
    expect(query.sql).toContain("set_config('pg_trgm.word_similarity_threshold'");
    expect(query.sql.split(', true)')).toHaveLength(3);
    expect(query.values).toEqual(['0.3', '0.45']);
  });

  it('did-you-mean reads the indexed dictionary, not the documents (D-P4)', () => {
    const query = renderSql(buildDidYouMeanQuery(['kubernets'], 'all'));
    expect(query.sql).toContain('FROM thread_board_words w');
    expect(query.sql).toContain('w.word % t.token');
    expect(query.sql).not.toContain('regexp_split_to_table');
    expect(query.sql).not.toContain('w.lang =');
    expect(query.values).toContainEqual(['kubernets']);
  });

  it('did-you-mean loosens the floor for short words behind a shared first letter', () => {
    const query = renderSql(buildDidYouMeanQuery(['skie'], 'all'));
    expect(query.sql).toContain('char_length(t.token) <=');
    expect(query.sql).toContain('left(w.word, 1) = left(t.token, 1)');
    expect(query.values).toContain(BOARD_DID_YOU_MEAN_SHORT_MIN_SIMILARITY);
    expect(query.values).toContain(BOARD_DID_YOU_MEAN_SHORT_WORD_MAX_LENGTH);
    expect(BOARD_DID_YOU_MEAN_SHORT_MIN_SIMILARITY).toBeLessThan(BOARD_DID_YOU_MEAN_MIN_SIMILARITY);
  });

  it('did-you-mean reads only the dictionary built from visible documents', () => {
    const query = renderSql(buildDidYouMeanQuery(['skie'], 'all'));
    expect(query.sql).toContain('FROM thread_board_words w');
    expect(query.sql).not.toContain('thread_board_docs');
  });

  it('did-you-mean honours the language filter', () => {
    const query = renderSql(buildDidYouMeanQuery(['kubernets'], 'de'));
    expect(query.sql).toContain('w.lang = ');
    expect(query.values).toContain('de');
  });
});
