import {
  createPrismaDatabase,
  type PrismaDatabase,
  type PrismaSession,
} from '../../../../generated/prisma/client';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

/** A real database that can be handed to a repository as its `PrismaService`. */
export type PgDatabase = PrismaDatabase & PrismaService;

export function openPgDatabase(url: string): PgDatabase {
  return createPrismaDatabase(url) as unknown as PgDatabase;
}

/**
 * Runs one SQL statement held in a string (a released migration step, a probe of a role's grants) and
 * answers the number of rows it changed.
 */
export async function runStatement(
  database: PrismaDatabase | PrismaSession,
  statement: string,
): Promise<number> {
  const literal = Object.assign([statement], { raw: [statement] });
  const done = await database.execute(database.raw.sql(literal).affectedCount().build());
  return done.affectedRows;
}

/** The rows of one SELECT held in a string; `columns` names each column's codec. */
export async function queryRows<Row>(
  database: PrismaDatabase | PrismaSession,
  statement: string,
  columns: Record<string, 'pg/text@1' | 'pg/int4@1' | 'pg/bool@1'>,
): Promise<Row[]> {
  const literal = Object.assign([statement], { raw: [statement] });
  const plan = database.raw.sql(literal).returnsRow(columns).build();
  return (await database.query(plan)) as unknown as Row[];
}
