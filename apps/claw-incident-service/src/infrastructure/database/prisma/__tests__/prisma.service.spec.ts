import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../prisma.service';
import { specDatabaseUrl } from './support/spec-database.helper';

describe.skipIf(!specDatabaseUrl)('PrismaService on PostgreSQL', () => {
  let service: PrismaService;

  beforeAll(async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      INCIDENT_DATABASE_URL: specDatabaseUrl,
    } as ReturnType<typeof AppConfig.get>);
    service = new PrismaService();
    await service.onModuleInit();
  });

  afterAll(async () => {
    await service.onModuleDestroy();
    vi.restoreAllMocks();
  });

  it('commits a transaction and rolls a failed one back', async () => {
    const key = `spec-${crypto.randomUUID()}`;
    const stored = (): Promise<unknown> => service.orm.public.IncidentConfig.where({ key }).first();

    await expect(
      service.transaction(async (tx) => {
        await tx.orm.public.IncidentConfig.create({ key, value: 'rolled-back' });
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    expect(await stored()).toBeNull();

    await service.transaction(async (tx) => {
      await tx.orm.public.IncidentConfig.create({ key, value: 'kept' });
    });
    expect(await stored()).toMatchObject({ value: 'kept', version: 1 });
  });

  it('runs raw statements', async () => {
    const rows = await service.query(
      service.raw.sql`SELECT 1 AS "one"`.returnsRow({ one: 'pg/int4@1' }).build(),
    );
    const written = await service.execute(service.raw.sql`SELECT 1`.affectedCount().build());

    expect(rows).toEqual([{ one: 1 }]);
    expect(written.affectedRows).toBe(1);
  });
});
