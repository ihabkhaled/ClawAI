import { param } from '@prisma/orm-postgres/runtime';
import postgresStatic, { contractFromJson } from '@prisma/orm-postgres/static';

import type { Contract } from '../../../generated/prisma';
import contractJson from '../../../generated/prisma/contract.json' with { type: 'json' };

/** The query builder without a connection: it only writes SQL, so constants can hold pieces of it. */
const builder = postgresStatic<Contract>({ contract: contractFromJson<Contract>(contractJson) });

/** A value of a raw statement. A date, a nullable or a list value goes through `timeParam` and friends first. */
export type SqlValue = Parameters<typeof builder.raw.sql>[1];

/** A piece of a raw statement. It is spliced where it is interpolated; its values stay bound parameters. */
type Returned = ReturnType<ReturnType<typeof builder.raw.sql>['returns']>;

export const sqlFragment = (strings: TemplateStringsArray, ...values: SqlValue[]): Returned =>
  builder.raw.sql(strings, ...values).returns('pg/text@1');

export type SqlFragment = Returned;

export const timeParam = (value: Date | null): ReturnType<typeof param> =>
  param(value, { codecId: 'pg/timestamp-date@1' });

export const textParam = (value: string | null): ReturnType<typeof param> =>
  param(value, { codecId: 'pg/text@1' });

export const int8Param = (value: bigint | null): ReturnType<typeof param> =>
  param(value, { codecId: 'pg/int8@1' });

/** The pieces with a separator between them. No piece is refused: an empty list is a caller's mistake. */
export function sqlJoin(parts: readonly SqlFragment[], separator: SqlFragment): SqlFragment {
  return parts.reduce((joined, part) => sqlFragment`${joined}${separator}${part}`);
}
