import { describe, expect, it, vi } from 'vitest';

import { PrismaService } from '../prisma.service';
import { specDatabaseUrl } from './support/spec-database.helper';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ AGENT_DATABASE_URL: process.env['CLAW_SPEC_DATABASE_URL'] }) },
}));

describe.skipIf(!specDatabaseUrl)('PrismaService on PostgreSQL', () => {
  it('connects, queries inside and outside a transaction, and closes', async () => {
    const service = new PrismaService();
    await service.onModuleInit();

    const one = service.raw.sql`SELECT 1 AS "one"`.returnsRow({ one: 'pg/int4@1' }).build();
    expect(await service.query(one)).toEqual([{ one: 1 }]);
    const counted = await service.transaction(async (tx) =>
      tx.orm.public.Device.where({ userId: 'nobody' }).aggregate((agg) => ({ n: agg.count() })),
    );
    expect(counted.n).toBe(0);
    await service.onModuleDestroy();
  });
});
