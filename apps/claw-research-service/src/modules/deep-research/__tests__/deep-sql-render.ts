import postgresStatic, { contractFromJson } from '@prisma/orm-postgres/static';

import type { Contract } from '../../../generated/prisma';
import contractJson from '../../../generated/prisma/contract.json' with { type: 'json' };
import type { ListDeepJobsDto } from '../dto/deep-job-list.dto';
import {
  jobListConditions as conditions,
  jobListCountSql as countSql,
  jobListPageSql as pageSql,
} from '../utilities/deep-job-list-query.utility';

/** The list statements as the driver would get them, rendered without a database; a parameter reads as `?`. */
const db = postgresStatic<Contract>({ contract: contractFromJson<Contract>(contractJson) });

type Rendered = { sql: string; values: unknown[] };

function rendered(plan: Parameters<typeof db.toSql>[0]): Rendered {
  const { sql, params } = db.toSql(plan);
  return { sql: sql.replaceAll(/\$\d+/gu, '?'), values: [...params] };
}

export const jobListConditions = (userId: string, query: ListDeepJobsDto): Rendered =>
  rendered(db.raw.sql`${conditions(userId, query)}`.affectedCount().build());

export const jobListPageSql = (userId: string, query: ListDeepJobsDto): Rendered =>
  rendered(pageSql(db.raw, userId, query));

export const jobListCountSql = (userId: string, query: ListDeepJobsDto): Rendered =>
  rendered(countSql(db.raw, userId, query));
