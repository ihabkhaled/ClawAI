import { createPrismaDatabase } from '../../../../../generated/prisma/client';
import type { PrismaService } from '../../prisma.service';

/** This run's own migrated database (tools/vitest/spec-database.setup.mjs). Unset: no server, so skip. */
export const specDatabaseUrl = process.env['CLAW_SPEC_DATABASE_URL'];

/**
 * A `PrismaService` on the spec database. Every spec file of the run shares that database: give each
 * spec its own user and record ids, and never assert the total of a table.
 */
export function connectSpecDatabase(): { prisma: PrismaService; close: () => Promise<void> } {
  const database = createPrismaDatabase(specDatabaseUrl ?? '');
  return { prisma: database as unknown as PrismaService, close: () => database.close() };
}
