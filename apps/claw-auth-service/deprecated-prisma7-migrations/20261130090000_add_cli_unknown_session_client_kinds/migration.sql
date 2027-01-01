-- One client dimension (shared meter, batch M2).
--
-- Additive and idempotent. CLI is the coding agent's command line; UNKNOWN is a
-- sign-in that did not say which app it is (it used to be stored as WEB).
-- Existing rows are not rewritten. This migration only adds the values: a new
-- enum value cannot be used in the transaction that adds it, so the table that
-- uses the type is in the next migration.
--
-- Rollback note: a Prisma client from before this migration cannot read a
-- session row holding CLI or UNKNOWN. Before running an older auth image again,
-- set those rows to VSCODE or WEB (or revoke them).
ALTER TYPE "SessionClientKind" ADD VALUE IF NOT EXISTS 'CLI';
ALTER TYPE "SessionClientKind" ADD VALUE IF NOT EXISTS 'UNKNOWN';
