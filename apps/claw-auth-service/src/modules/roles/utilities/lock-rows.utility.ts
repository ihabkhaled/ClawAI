import { type Prisma } from '../../../generated/prisma';

/**
 * Row locks that serialise a role assignment against a permission change on the same role, so the
 * super-administrator check and the write see one state. `FOR NO KEY UPDATE`, not `FOR UPDATE`: it
 * excludes other writers but never blocks a sign-up inserting a row that references the role.
 * Roles are locked in id order so two writers cannot deadlock each other.
 */
export async function lockRoleRows(
  tx: Prisma.TransactionClient,
  roleIds: readonly (string | null)[],
): Promise<void> {
  const ids = [...new Set(roleIds.filter((id): id is string => id !== null))].sort((a, b) =>
    a.localeCompare(b),
  );
  for (const id of ids) {
    await tx.$queryRaw`SELECT "id" FROM "roles" WHERE "id" = ${id} FOR NO KEY UPDATE`;
  }
}

/** Serialises two role changes of the same account. */
export async function lockUserRow(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
}
