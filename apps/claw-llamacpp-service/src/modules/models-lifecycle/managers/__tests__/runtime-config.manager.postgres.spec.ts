import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { catalogRow } from '../../../catalog/repositories/__tests__/support/catalog-row.helper';
import { CatalogRepository } from '../../../catalog/repositories/catalog.repository';
import { RuntimeConfigManager } from '../runtime-config.manager';

describe.skipIf(!specDatabaseUrl)('RuntimeConfigManager on PostgreSQL', () => {
  let manager: RuntimeConfigManager;
  let catalog: CatalogRepository;
  let close: () => Promise<void>;
  const config = vi.spyOn(AppConfig, 'get');

  beforeAll(() => {
    config.mockReturnValue({ LLAMACPP_DEFAULT_CTX_SIZE: 4096 } as unknown as ReturnType<
      typeof AppConfig.get
    >);
    const database = connectSpecDatabase();
    manager = new RuntimeConfigManager(database.prisma);
    catalog = new CatalogRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => {
    config.mockRestore();
    await close();
  });

  it('answers the defaults until a model has a config, then stores and replaces it', async () => {
    const { id: modelId } = await catalog.createImported(catalogRow());
    const defaults = {
      modelId,
      nGpuLayers: null,
      ctxSize: 4096,
      cpuMoe: false,
      threads: null,
      customArgs: null,
    };
    expect(await manager.resolve(modelId)).toEqual(defaults);

    const saved = { nGpuLayers: 20, ctxSize: 8192, cpuMoe: true, threads: 8, customArgs: '-fa' };
    expect(await manager.update(modelId, saved)).toEqual({ modelId, ...saved });

    expect(await manager.update(modelId, {})).toEqual(defaults);
    expect(await manager.resolve(modelId)).toEqual(defaults);
  });
});
