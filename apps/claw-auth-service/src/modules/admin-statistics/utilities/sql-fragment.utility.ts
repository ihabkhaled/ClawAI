import { SQL_RAW_LANE } from '../constants/sql-fragment.constants';
import { type SqlFragment, type SqlValue } from '../types/sql-fragment.types';

// Raw SQL built from pieces. A piece is a template of this service's raw lane, so a value put into it
// stays a bound parameter and a piece put into it is spliced in as SQL.

/** One piece of a statement. The codec named here is never read: a piece is not selected on its own. */
export function sqlFragment(strings: TemplateStringsArray, ...values: SqlValue[]): SqlFragment {
  return SQL_RAW_LANE.sql(strings, ...values).returns('pg/text@1');
}

/** Text that is part of the statement itself. Constants of this code only, never caller input. */
export function sqlConstant(text: string): SqlFragment {
  return sqlFragment(Object.assign([text], { raw: [text] }));
}

/** The conditions joined by AND; the caller passes at least one. */
export function andSql(conditions: readonly SqlFragment[]): SqlFragment {
  return conditions.reduce((joined, condition) => sqlFragment`${joined} AND ${condition}`);
}
