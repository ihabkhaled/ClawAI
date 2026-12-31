import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { FileManageKind } from '../../enums/file-manage-kind.enum';
import { FileManageRepository } from '../file-manage.repository';

const at = (day: number): Date => new Date(Date.UTC(2030, 0, day));

describe.skipIf(!specDatabaseUrl)('FileManageRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: FileManageRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new FileManageRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const make = async (
    userId: string,
    filename: string,
    day: number,
    extra: { mimeType?: string; parentFileId?: string; retentionExpiresAt?: Date } = {},
  ): Promise<string> =>
    (
      await prisma.orm.public.File.select('id').create({
        userId,
        filename,
        mimeType: 'text/plain',
        sizeBytes: 1,
        storagePath: '/x',
        createdAt: at(day),
        ...extra,
      })
    ).id;

  it('searches the owner live top files by name, kind and date', async () => {
    const userId = randomUUID();
    const report = await make(userId, 'Sales Report 50%.pdf', 2, { mimeType: 'application/pdf' });
    const accent = await make(userId, 'cafe\u0301 menu.png', 3, { mimeType: 'image/png' });
    const hidden = await make(userId, 'zz\u200Bz', 1);
    await make(userId, 'Sales Report 500.pdf', 4, { retentionExpiresAt: new Date(0) });
    await make(userId, 'child report', 5, { parentFileId: report });
    await make(randomUUID(), 'Sales Report 50%.pdf', 2);
    const find = async (criteria: Record<string, unknown>): Promise<string[]> =>
      (await repository.search({ userId, ...criteria }, 10)).map((row) => row.id);

    expect(await find({})).toEqual([accent, report, hidden]);
    expect(await find({ query: 'report  50% sales' })).toEqual([report, hidden]);
    expect(await find({ query: 'caf\u00E9' })).toEqual([accent, hidden]);
    expect(await find({ kind: FileManageKind.IMAGE })).toEqual([accent]);
    expect(await find({ kind: FileManageKind.PDF })).toEqual([report]);
    expect(await find({ createdAfter: at(2), createdBefore: at(2) })).toEqual([report]);
    expect(await repository.search({ userId }, 1)).toHaveLength(1);
  });

  it('returns only the owner ids and their children', async () => {
    const userId = randomUUID();
    const parent = await make(userId, 'p.zip', 1, { mimeType: 'application/zip' });
    const child = await make(userId, 'c', 2, { parentFileId: parent });
    const other = await make(randomUUID(), 'o', 1);

    const owned = await repository.findOwned(userId, [parent, other, 'missing']);
    expect(owned.map((row) => row.id)).toEqual([parent]);
    expect(owned[0]).not.toHaveProperty('storagePath');
    expect(await repository.findChildIds(userId, [parent])).toEqual([child]);
    expect(await repository.findChildIds(randomUUID(), [parent])).toEqual([]);
  });
});
