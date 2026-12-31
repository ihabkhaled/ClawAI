import { sqlTag, statements } from '../../constants/sql.constants';
import type { SqlFragment } from '../../types/sql.types';

/** The text and bound values a built statement (or a fragment) would send to PostgreSQL. */
export function renderSql(part: SqlFragment | Parameters<typeof statements.toSql>[0]): {
  sql: string;
  values: unknown[];
} {
  const plan = 'buildAst' in part ? sqlTag`${part}`.affectedCount().build() : part;
  const { sql, params } = statements.toSql(plan);
  return { sql, values: [...params] };
}
