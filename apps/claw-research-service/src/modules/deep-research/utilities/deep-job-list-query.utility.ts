import type { SqlQueryPlan } from '@prisma/orm-family-sql/relational-core/plan';
import type { PrismaSession } from '../../../generated/prisma/client';
import { withoutNul } from '../../../common/utilities/without-nul.utility';
import { DEEP_JOB_SORT_COLUMNS } from '../constants/deep-job-list.constants';
import { DB_NOW_SQL } from '../constants/deep-job-pause.constants';
import type { ListDeepJobsDto } from '../dto/deep-job-list.dto';
import { type SqlFragment, sqlFragment, sqlJoin, timeParam } from './deep-sql.utility';

const DEFAULT_SORT_FRAGMENT = DEEP_JOB_SORT_COLUMNS.createdAt;
const SORT_FRAGMENTS: ReadonlyMap<string, SqlFragment> = new Map(
  Object.entries(DEEP_JOB_SORT_COLUMNS),
);

const LIKE_SPECIAL = /[\\%_]/gu;

/** Text for a LIKE pattern with the wildcards turned into plain characters (backslash is the escape). */
export const likeContains = (text: string): string => `%${text.replaceAll(LIKE_SPECIAL, '\\$&')}%`;

/** The search text as stored: no NUL (PostgreSQL refuses it), no edge space, one space between words. */
export const cleanSearchText = (text: string): string =>
  withoutNul(text).replaceAll(/\s+/gu, ' ').trim();

/**
 * A job matches when its stored full-text document holds the words (whole words),
 * the title or topic holds the text as a part of a word (any script, wildcards
 * escaped), or a word of the title or topic is close to it (typos). Every value
 * travels as a parameter.
 */
const searchMatch = (text: string): SqlFragment =>
  sqlFragment`(
    "searchDocument" @@ websearch_to_tsquery('simple', ${text})
    OR "title" ILIKE ${likeContains(text)}
    OR "topic" ILIKE ${likeContains(text)}
    OR ${text} <% "title"
    OR ${text} <% "topic"
  )`;

const reportExists = sqlFragment`COALESCE("reportMarkdown" IS NOT NULL OR "report"->>'status' = 'READY', false)`;

/** Always the owner's, never a deleted job or an expired report; then each filter that was sent. */
export function jobListConditions(userId: string, query: ListDeepJobsDto): SqlFragment {
  const parts: SqlFragment[] = [
    sqlFragment`"userId" = ${userId}`,
    sqlFragment`"deletedAt" IS NULL`,
    sqlFragment`("reportExpiresAt" IS NULL OR "reportExpiresAt" > ${DB_NOW_SQL})`,
  ];
  const text = query.q === undefined ? '' : cleanSearchText(query.q);
  if (text !== '') {
    parts.push(searchMatch(text));
  }
  if (query.status !== undefined) {
    parts.push(sqlFragment`"status" = ${query.status}::"ResearchJobStatus"`);
  }
  if (query.origin !== undefined) {
    parts.push(sqlFragment`"origin" = ${query.origin}::"ResearchJobOrigin"`);
  }
  if (query.billing !== undefined) {
    parts.push(sqlFragment`"billing" = ${query.billing}::"ResearchJobBilling"`);
  }
  if (query.language !== undefined) {
    const code = query.language.toLowerCase();
    parts.push(sqlFragment`(lower("language") = ${code} OR ${code} = ANY("languages"))`);
  }
  if (query.from !== undefined) {
    parts.push(sqlFragment`"createdAt" >= ${timeParam(query.from)}`);
  }
  if (query.to !== undefined) {
    parts.push(sqlFragment`"createdAt" <= ${timeParam(query.to)}`);
  }
  if (query.hasReport !== undefined) {
    parts.push(query.hasReport ? reportExists : sqlFragment`NOT ${reportExists}`);
  }
  return sqlJoin(parts, sqlFragment` AND `);
}

/** Relevance exists only with search text; anything else sorts by the chosen column, newest first by default. */
function orderBy(query: ListDeepJobsDto, text: string): SqlFragment {
  const direction = query.order === 'asc' ? sqlFragment`ASC` : sqlFragment`DESC`;
  const sort = query.sort ?? (text === '' ? 'createdAt' : 'relevance');
  const tail =
    sort === 'createdAt' ? sqlFragment`, "id" DESC` : sqlFragment`, "createdAt" DESC, "id" DESC`;
  if (sort === 'relevance') {
    if (text === '') {
      return sqlFragment`"createdAt" ${direction}, "id" DESC`;
    }
    return sqlFragment`(ts_rank("searchDocument", websearch_to_tsquery('simple', ${text}))
      + GREATEST(word_similarity(${text}, coalesce("title", '')), word_similarity(${text}, "topic"))) ${direction}${tail}`;
  }
  return sqlFragment`${SORT_FRAGMENTS.get(sort) ?? DEFAULT_SORT_FRAGMENT} ${direction}${tail}`;
}

export function jobListPageSql(
  raw: PrismaSession['raw'],
  userId: string,
  query: ListDeepJobsDto,
): SqlQueryPlan<{ id: string; total: bigint }> {
  const text = query.q === undefined ? '' : cleanSearchText(query.q);
  const offset = (query.page - 1) * query.limit;
  return raw.sql`SELECT "id", count(*) OVER () AS "total" FROM "research_jobs"
    WHERE ${jobListConditions(userId, query)}
    ORDER BY ${orderBy(query, text)}
    LIMIT ${query.limit} OFFSET ${offset}`
    .returnsRow({ id: 'pg/text@1', total: 'pg/int8@1' })
    .build();
}

export function jobListCountSql(
  raw: PrismaSession['raw'],
  userId: string,
  query: ListDeepJobsDto,
): SqlQueryPlan<{ total: bigint }> {
  return raw.sql`SELECT count(*) AS "total" FROM "research_jobs" WHERE ${jobListConditions(userId, query)}`
    .returnsRow({ total: 'pg/int8@1' })
    .build();
}
