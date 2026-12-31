import { afterAll, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../prisma.service';
import { specDatabaseUrl } from './support/spec-database.helper';

describe.skipIf(!specDatabaseUrl)('PrismaService on PostgreSQL', () => {
  const config = vi.spyOn(AppConfig, 'get').mockReturnValue({
    OLLAMA_DATABASE_URL: specDatabaseUrl ?? '',
  } as unknown as ReturnType<typeof AppConfig.get>);

  afterAll(() => config.mockRestore());

  it('connects to its configured database, commits and rolls back, then closes', async () => {
    const prisma = new PrismaService();
    await prisma.onModuleInit();
    const name = `svc-${process.pid}-${Date.now()}`;
    const rows = async (): Promise<unknown[]> =>
      prisma.orm.public.PullJob.where({ modelName: name }).all();

    await prisma.transaction(async (tx) => {
      await tx.orm.public.PullJob.create({ modelName: name, runtime: 'OLLAMA' });
    });
    await expect(
      prisma.transaction(async (tx) => {
        await tx.orm.public.PullJob.create({ modelName: name, runtime: 'OLLAMA' });
        throw new Error('undo');
      }),
    ).rejects.toThrow('undo');

    expect(await rows()).toHaveLength(1);
    await prisma.onModuleDestroy();
  });
});
