import type { PrismaSession } from '../../generated/prisma/client';

/** Holds the lock for `key` until the surrounding transaction ends. */
export async function takeAdvisoryLock(
  tx: Pick<PrismaSession, 'execute' | 'raw'>,
  key: string,
): Promise<void> {
  await tx.execute(
    tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`.affectedCount().build(),
  );
}
