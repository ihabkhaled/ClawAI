import { describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../prisma.service';
import { specDatabaseUrl } from './support/spec-database.helper';

describe.skipIf(!specDatabaseUrl)('PrismaService on PostgreSQL', () => {
  it('connects, runs queries and a transaction on the configured database, then closes', async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      RESEARCH_DATABASE_URL: specDatabaseUrl ?? '',
    } as never);
    const prisma = new PrismaService();
    await prisma.onModuleInit();

    const rows = await prisma.query(
      prisma.raw.sql`SELECT 1 AS "one"`.returnsRow({ one: 'pg/int4@1' }).build(),
    );
    const inTransaction = await prisma.transaction((tx) =>
      tx.orm.public.ResearchRun.where({ id: 'none' }).first(),
    );
    await prisma.onModuleDestroy();

    expect(rows).toEqual([{ one: 1 }]);
    expect(inTransaction).toBeNull();
    vi.restoreAllMocks();
  });
});
