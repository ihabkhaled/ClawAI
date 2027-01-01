import { createPrismaDatabase } from '../../../../../generated/prisma/client';
import type { PrismaService } from '../../prisma.service';

/** This spec file's own migrated database (tools/vitest/spec-database.file.mjs). Unset: no server, so skip. */
export const specDatabaseUrl = process.env['CLAW_SPEC_DATABASE_URL'];

/** A `PrismaService` on the spec database. The file starts with only the rows the migrations made. */
export function connectSpecDatabase(): { prisma: PrismaService; close: () => Promise<void> } {
  const database = createPrismaDatabase(specDatabaseUrl ?? '');
  return { prisma: database as unknown as PrismaService, close: () => database.close() };
}
