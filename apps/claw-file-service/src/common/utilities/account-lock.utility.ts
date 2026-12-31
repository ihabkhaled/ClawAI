import { createHash } from 'node:crypto';
import type { PrismaSession } from '../../generated/prisma/client';

/** What `deleted_accounts` is keyed by: the id itself is dropped once the purge is complete. */
export function accountHash(userId: string): string {
  return createHash('sha256').update(userId).digest('hex');
}

/**
 * Whether the account was deleted, asked inside the writing transaction under the SHARED account
 * lock. Recording a deletion takes the EXCLUSIVE one, so it waits for every write already running
 * (the purge then sees their rows) and every later write sees the deletion. Without the lock a
 * write could check, the purge could finish, and the row would commit afterwards.
 */
export async function isOwnerDeleted(transaction: PrismaSession, userId: string): Promise<boolean> {
  await transaction.query(
    transaction.raw
      .sql`SELECT pg_advisory_xact_lock_shared(hashtextextended(${userId}, 0))::text AS "locked"`
      .returnsRow({ locked: 'pg/text@1' })
      .build(),
  );
  const found = (
    await transaction.orm.public.DeletedAccount.where({
      accountHash: accountHash(userId),
    }).aggregate((agg) => ({ total: agg.count() }))
  ).total;
  return found > 0;
}

/** The exclusive side of `isOwnerDeleted`, taken while the deletion is recorded. */
export async function lockAccountForDeletion(
  transaction: PrismaSession,
  userId: string,
): Promise<void> {
  await transaction.query(
    transaction.raw
      .sql`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))::text AS "locked"`
      .returnsRow({ locked: 'pg/text@1' })
      .build(),
  );
}
