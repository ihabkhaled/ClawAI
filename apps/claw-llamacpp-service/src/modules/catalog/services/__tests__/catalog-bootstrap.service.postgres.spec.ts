import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DownloadStatus } from '../../../../common/enums';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { FRONTIER_CATALOG_ENTRIES } from '../../constants/frontier-catalog-entries.constants';
import { CatalogRepository } from '../../repositories/catalog.repository';
import { CatalogBootstrapService } from '../catalog-bootstrap.service';

describe.skipIf(!specDatabaseUrl)('CatalogBootstrapService on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
  });

  afterAll(async () => close());

  it('seeds every frontier entry and, run again, restores it without losing its state', async () => {
    const service = new CatalogBootstrapService(prisma);
    const repository = new CatalogRepository(prisma);
    await service.onApplicationBootstrap();
    const [entry] = FRONTIER_CATALOG_ENTRIES;
    const seeded = await repository.findByName(entry?.name ?? '', entry?.tag ?? '');
    const id = seeded?.id ?? '';
    await repository.updateDownloadStatus(id, DownloadStatus.PULLING);
    await prisma.orm.public.FrontierCatalogEntry.where({ id }).updateFirst({ displayName: 'x' });

    await service.onApplicationBootstrap();

    expect(await repository.findById(id)).toMatchObject({
      displayName: entry?.displayName,
      downloadStatus: DownloadStatus.PULLING,
    });
    for (const { name, tag } of FRONTIER_CATALOG_ENTRIES) {
      expect(await repository.findByName(name, tag)).toMatchObject({ name, tag });
    }
  });

  it('keeps the service booting when the seed fails', async () => {
    const failing = connectSpecDatabase();
    await failing.close();

    await expect(
      new CatalogBootstrapService(failing.prisma).onApplicationBootstrap(),
    ).resolves.toBeUndefined();
  });
});
