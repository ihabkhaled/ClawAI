import postgresStatic, { contractFromJson } from '@prisma/orm-postgres/static';

import type { Contract } from '../../../../generated/prisma/contract';
import contractJson from '../../../../generated/prisma/contract.json' with { type: 'json' };

/** Builds statements without a connection; a service runs the built plan on its own client. */
export const statements = postgresStatic({ contract: contractFromJson<Contract>(contractJson) });

/** The tagged template of raw SQL: every value is a bound parameter. */
export const sqlTag = statements.raw.sql;

export const EMPTY_SQL = sqlTag``.returns('pg/text@1');
