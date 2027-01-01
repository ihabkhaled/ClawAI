import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DownloadStatus, LoadStatus, ModelCategory, QualityTier } from '../../../../common/enums';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { CatalogRepository } from '../catalog.repository';
import { catalogRow } from './support/catalog-row.helper';

describe.skipIf(!specDatabaseUrl)('CatalogRepository on PostgreSQL', () => {
  let repository: CatalogRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new CatalogRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('imports a row with its lists, size and defaults and finds it again', async () => {
    const data = catalogRow();

    const created = await repository.createImported(data);

    expect(created).toMatchObject({
      capabilities: ['code'],
      fileSizeBytes: 5_000_000_000n,
      isRecommended: false,
      available: true,
      downloadStatus: DownloadStatus.AVAILABLE,
      loadStatus: LoadStatus.UNLOADED,
      manifestSha256: null,
    });
    expect(await repository.findById(created.id)).toEqual(created);
    expect(await repository.findByName(data.name, data.tag)).toEqual(created);
    expect(await repository.findById('missing')).toBeNull();
    expect(await repository.findByName(data.name, 'other')).toBeNull();
  });

  it('re-imports the same name and tag in place, keeping its sizing and state', async () => {
    const data = catalogRow();
    const first = await repository.createImported(data);
    await repository.updateDownloadStatus(first.id, DownloadStatus.READY);
    await repository.updateMetadata(first.id, { available: false });

    const again = await repository.createImported({
      ...data,
      displayName: 'Renamed',
      fileSizeBytes: 9n,
      totalParamsB: 99,
    });

    expect(again).toMatchObject({
      id: first.id,
      displayName: 'Renamed',
      fileSizeBytes: 9n,
      totalParamsB: 7,
      available: true,
      downloadStatus: DownloadStatus.READY,
    });
  });

  it('lists available matches largest first and counts past the limit', async () => {
    const token = randomUUID().replaceAll('-', '');
    const row = (suffix: string, over = {}): ReturnType<typeof catalogRow> =>
      catalogRow({ name: `${token}-${suffix}`, ...over });
    await repository.createImported(row('small'));
    await repository.createImported(row('big', { totalParamsB: 70 }));
    await repository.createImported(row('best', { qualityTier: QualityTier.BEST }));
    await repository.createImported(row('think', { category: ModelCategory.THINKING }));
    const gone = await repository.createImported(row('gone'));
    await repository.updateMetadata(gone.id, { available: false, manifestSha256: 'abc' });
    const names = async (filters: object): Promise<string[]> =>
      (await repository.list({ search: token.toUpperCase(), ...filters })).rows.map((entry) =>
        entry.name.slice(token.length + 1),
      );

    expect(await names({})).toEqual(['big', 'best', 'small', 'think']);
    expect(await names({ category: ModelCategory.THINKING })).toEqual(['think']);
    expect(await names({ qualityTier: QualityTier.BEST })).toEqual(['best']);
    const limited = await repository.list({ search: token, limit: 1 });
    expect(limited.rows).toHaveLength(1);
    expect(limited.total).toBe(4);
    expect((await repository.list({ search: randomUUID() })).total).toBe(0);
  });

  it('offers only ready and available entries for routing', async () => {
    const ready = await repository.createImported(catalogRow());
    const hidden = await repository.createImported(catalogRow());
    const pending = await repository.createImported(catalogRow());
    await repository.updateDownloadStatus(ready.id, DownloadStatus.READY);
    await repository.updateDownloadStatus(hidden.id, DownloadStatus.READY);
    await repository.updateMetadata(hidden.id, { available: false });
    await repository.updateLoadStatus(ready.id, LoadStatus.LOADING);

    const rows = await repository.findAllReadyForRouting();

    const ids = rows.map((row) => row.id);
    expect(ids).toContain(ready.id);
    expect(ids).not.toContain(hidden.id);
    expect(ids).not.toContain(pending.id);
    expect(rows.find((row) => row.id === ready.id)?.loadStatus).toBe(LoadStatus.LOADING);
  });

  it('refuses to change an entry that does not exist', async () => {
    await expect(repository.updateDownloadStatus('missing', DownloadStatus.ERROR)).rejects.toThrow(
      'FrontierCatalogEntry',
    );
    await expect(repository.updateLoadStatus('missing', LoadStatus.FAILED)).rejects.toThrow(
      'FrontierCatalogEntry',
    );
    await expect(repository.updateMetadata('missing', { available: true })).rejects.toThrow(
      'FrontierCatalogEntry',
    );
  });
});
