import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../prisma.service';
import { specDatabaseUrl } from './support/spec-database.helper';

describe.skipIf(!specDatabaseUrl)('PrismaService on PostgreSQL', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('connects, runs every query member and rolls back a failed transaction', async () => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      AUTH_DATABASE_URL: specDatabaseUrl ?? '',
    } as ReturnType<typeof AppConfig.get>);
    const service = new PrismaService();
    await service.onModuleInit();
    const key = `spec.prisma-service.${String(Date.now())}`;

    await expect(
      service.transaction(async (tx) => {
        await tx.orm.public.SystemSetting.create({ key, value: '1' });
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    expect(await service.orm.public.SystemSetting.where({ key }).first()).toBeNull();
    const { affectedRows } = await service.execute(
      service.raw.sql`UPDATE "system_settings" SET "value" = '2' WHERE "key" = ${key}`
        .affectedCount()
        .build(),
    );
    expect(affectedRows).toBe(0);
    const rows = await service.query(
      service.raw.sql`SELECT 41 + 1 AS answer`.returnsRow({ answer: 'pg/int4@1' }).build(),
    );
    expect(rows).toEqual([{ answer: 42 }]);
    await service.onModuleDestroy();
  });
});
