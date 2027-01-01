import { param } from '@prisma/orm-postgres/runtime';

import { sqlTag } from './constants/sql.constants';
import type { SqlFragment } from './types/sql.types';

export function sqlFragment(
  strings: TemplateStringsArray,
  ...values: Parameters<typeof sqlTag>[1][]
): SqlFragment {
  return sqlTag(strings, ...values).returns('pg/text@1');
}

export function joinWithAnd(parts: readonly SqlFragment[]): SqlFragment {
  return parts.reduce((joined, part) => sqlFragment`${joined} AND ${part}`);
}

/** A `text[]` parameter, for `= ANY(...)` and `unnest(...)`. */
export function textArray(values: readonly string[]): ReturnType<typeof param> {
  return param([...values], { codecId: 'pg/text@1' });
}

export function nullableText(value: string | null): ReturnType<typeof param> {
  return param(value, { codecId: 'pg/text@1' });
}

export function nullableBoolean(value: boolean | null): ReturnType<typeof param> {
  return param(value, { codecId: 'pg/bool@1' });
}

/** For a `timestamp(3)` column (the Prisma default); read and written as UTC. */
export function timestampParam(value: Date): ReturnType<typeof param> {
  return param(value, { codecId: 'pg/timestamp-date@1' });
}

export function timestamptzParam(value: Date): ReturnType<typeof param> {
  return param(value, { codecId: 'pg/timestamptz-date@1' });
}
