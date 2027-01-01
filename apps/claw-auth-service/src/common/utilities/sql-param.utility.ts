import { ParamRef } from '@prisma/orm-postgres/relational-core/ast';
import { param } from '@prisma/orm-postgres/runtime';

// The raw SQL lane types only strings, numbers, bigints and booleans by itself; these name the rest.

/** A value compared with or written to a `timestamp` column. */
export function sqlTimestamp(value: Date): ReturnType<typeof param> {
  return param(value, { codecId: 'pg/timestamp-date@1' });
}

/** A list bound as ONE `text[]` parameter, for `= ANY(...)`. */
export function sqlTextList(values: readonly string[]): ReturnType<typeof param> {
  return ParamRef.of([...values], { codec: { codecId: 'pg/text@1', many: true } });
}
