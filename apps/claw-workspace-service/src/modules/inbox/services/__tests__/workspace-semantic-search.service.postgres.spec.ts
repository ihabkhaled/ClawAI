import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { guardedFetch } from '../../../../common/utilities/guarded-fetch.utility';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  makeConnector,
  makeObject,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-records.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { RabbitMQService } from '@claw/shared-rabbitmq';
import { WorkspaceObjectEmbedConsumer } from '../../consumers/workspace-object-embed.consumer';
import { WorkspaceSemanticSearchService } from '../workspace-semantic-search.service';

vi.mock('../../../../common/utilities/guarded-fetch.utility', () => ({ guardedFetch: vi.fn() }));

describe.skipIf(!specDatabaseUrl)('workspace embeddings on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
  });

  afterAll(async () => close());

  it('hydrates search hits from the stored objects', async () => {
    const object = await makeObject(prisma, await makeConnector(prisma), {
      title: 'Found',
      url: 'https://x.test/1',
    });
    vi.mocked(guardedFetch).mockResolvedValueOnce(
      Response.json({
        hits: [{ workspaceObjectId: object.id }, { workspaceObjectId: 'gone' }],
        topK: 2,
        embeddingModel: 'm',
      }),
    );

    const result = await new WorkspaceSemanticSearchService(prisma).search({
      userId: object.userId,
      query: 'q',
      topK: 2,
    });

    expect(result.hits).toMatchObject([
      { title: 'Found', url: 'https://x.test/1', authorId: null },
      { title: null, url: null },
    ]);
  });

  it('embeds the most recently updated objects of the synced connector', async () => {
    const connector = await makeConnector(prisma);
    await makeObject(prisma, connector, { title: 'older one', updatedAt: new Date('2000-01-01') });
    await makeObject(prisma, connector, { title: 'newer one', content: 'text' });
    vi.mocked(guardedFetch).mockClear().mockResolvedValue(Response.json({}));
    const consumer = new WorkspaceObjectEmbedConsumer({} as RabbitMQService, prisma);

    await consumer.handle({
      connectorId: connector.id,
      userId: connector.userId,
      provider: 'GITHUB',
      objectCount: 1,
    } as never);

    const bodies = vi.mocked(guardedFetch).mock.calls.map((call) => String(call[2]?.body));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain('newer one\\ntext');
  });
});
