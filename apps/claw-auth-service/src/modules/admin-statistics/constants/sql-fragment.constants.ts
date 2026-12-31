import postgresStatic, { contractFromJson } from '@prisma/orm-postgres/static';

import type { Contract } from '../../../generated/prisma';
import contractJson from '../../../generated/prisma/contract.json' with { type: 'json' };

// The raw lane of this service without a database connection: it only builds statement pieces.
export const SQL_RAW_LANE = postgresStatic<Contract>({
  contract: contractFromJson<Contract>(contractJson),
}).raw;

export const EMPTY_SQL = SQL_RAW_LANE.sql``.returns('pg/text@1');
