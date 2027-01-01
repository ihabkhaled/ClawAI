import { ParamRef } from '@prisma/orm-postgres/relational-core/ast';

/** A list bound as ONE `text[]` parameter, for `= ANY(...)`. */
export function sqlTextList(values: readonly string[]): ParamRef {
  return ParamRef.of([...values], { codec: { codecId: 'pg/text@1', many: true } });
}
