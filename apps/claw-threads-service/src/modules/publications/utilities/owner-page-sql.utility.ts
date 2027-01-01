import type { SqlQueryPlan } from '@prisma/orm-family-sql/relational-core/plan';
import { EMPTY_SQL, sqlTag } from '../../../infrastructure/database/prisma/constants/sql.constants';
import { joinWithAnd, sqlFragment } from '../../../infrastructure/database/prisma/sql.utility';
import type { SqlFragment } from '../../../infrastructure/database/prisma/types/sql.types';
import {
  OWNER_PAGE_SHOWN_TITLE_SQL,
  OWNER_PAGE_STATUS_SQL,
  OWNER_PAGE_TITLE_JOINS,
} from '../constants/owner-page-sql.constants';
import type { OwnerPageFilter } from '../types/owner-publication-page.types';

/** Escapes the three LIKE metacharacters so user text is matched literally (`ESCAPE '\'`). */
export function escapeLikePattern(text: string): string {
  return text.replaceAll(/[\\%_]/g, String.raw`\$&`);
}

/** True when the search text is the word "untitled" or a part of it, in any letter case. */
export function matchesUntitledPlaceholder(q: string): boolean {
  return 'untitled'.includes(q.toLowerCase());
}

function whereClause(filter: OwnerPageFilter): SqlFragment {
  const conditions: SqlFragment[] = [sqlFragment`p."owner_id" = ${filter.ownerId}`];
  if (filter.status !== 'ALL')
    conditions.push(sqlFragment`${OWNER_PAGE_STATUS_SQL} = ${filter.status}`);
  if (filter.q) {
    // ILIKE on an escaped literal: no regex, so no ReDoS. A scan bounded to this owner's rows.
    const pattern = `%${escapeLikePattern(filter.q)}%`;
    const match = sqlFragment`${OWNER_PAGE_SHOWN_TITLE_SQL} ILIKE ${pattern} ESCAPE '\\'`;
    // A row with no title at all is shown as "Untitled", so the word (or a part of it) finds it.
    conditions.push(
      matchesUntitledPlaceholder(filter.q)
        ? sqlFragment`(${match} OR ${OWNER_PAGE_SHOWN_TITLE_SQL} IS NULL)`
        : match,
    );
  }
  return joinWithAnd(conditions);
}

/** The ids of one page, newest first; the id breaks ties so pages never overlap or skip. */
export function buildOwnerPageIdsQuery(
  filter: OwnerPageFilter,
  limit: number,
  offset: number,
): SqlQueryPlan<{ id: string }> {
  return sqlTag`
    SELECT p."id" AS "id"
    FROM "thread_publications" p
    ${filter.q ? OWNER_PAGE_TITLE_JOINS : EMPTY_SQL}
    WHERE ${whereClause(filter)}
    ORDER BY p."created_at" DESC, p."id" DESC
    LIMIT ${limit} OFFSET ${offset}`
    .returnsRow({ id: 'pg/text@1' })
    .build();
}

/** COUNT of the same filter, for `total`. */
export function buildOwnerPageCountQuery(filter: OwnerPageFilter): SqlQueryPlan<{ total: number }> {
  return sqlTag`
    SELECT COUNT(*)::int AS "total"
    FROM "thread_publications" p
    ${filter.q ? OWNER_PAGE_TITLE_JOINS : EMPTY_SQL}
    WHERE ${whereClause(filter)}`
    .returnsRow({ total: 'pg/int4@1' })
    .build();
}
