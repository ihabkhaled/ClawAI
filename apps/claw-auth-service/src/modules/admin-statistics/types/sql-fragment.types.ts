import { type EMPTY_SQL, type SQL_RAW_LANE } from '../constants/sql-fragment.constants';

export type SqlValue =
  Parameters<typeof SQL_RAW_LANE.sql> extends [TemplateStringsArray, ...infer Values]
    ? Values[number]
    : never;

export type SqlFragment = typeof EMPTY_SQL;
