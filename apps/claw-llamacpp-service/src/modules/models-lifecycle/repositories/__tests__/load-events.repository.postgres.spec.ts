import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LoadEventType } from '../../../../common/enums';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { catalogRow } from '../../../catalog/repositories/__tests__/support/catalog-row.helper';
import { CatalogRepository } from '../../../catalog/repositories/catalog.repository';
import { LoadEventsRepository } from '../load-events.repository';

describe.skipIf(!specDatabaseUrl)('LoadEventsRepository on PostgreSQL', () => {
  let repository: LoadEventsRepository;
  let catalog: CatalogRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new LoadEventsRepository(database.prisma);
    catalog = new CatalogRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('records events and returns the newest first', async () => {
    const { id: modelId } = await catalog.createImported(catalogRow());

    await repository.record({ modelId, eventType: LoadEventType.LOAD_REQUESTED });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await repository.record({
      modelId,
      eventType: LoadEventType.CRASHED,
      pid: 42,
      port: 8080,
      errorMessage: 'segfault',
    });

    const own = (await repository.findRecent(100)).filter((event) => event.modelId === modelId);
    expect(own).toMatchObject([
      { eventType: LoadEventType.CRASHED, pid: 42, port: 8080, errorMessage: 'segfault' },
      { eventType: LoadEventType.LOAD_REQUESTED, pid: null, port: null, errorMessage: null },
    ]);
    expect(await repository.findRecent(1)).toHaveLength(1);
  });
});
