import type { PrismaSession } from '../../generated/prisma/client';

/** Takes a PostgreSQL advisory lock that the open transaction holds until it ends. */
export async function acquireTransactionLock(tx: PrismaSession, lockId: number): Promise<void> {
  const plan = tx.raw.sql`SELECT pg_advisory_xact_lock(${lockId})::text AS "locked"`
    .returnsRow({ locked: 'pg/text@1' })
    .build();
  await tx.query(plan);
}
