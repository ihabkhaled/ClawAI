import { ResearchSourceType } from '../../../generated/prisma';
import { FreeSourceId } from '../../free-discovery/enums/free-source-id.enum';
import { DeepJobFreeSourcesManager } from '../managers/deep-job-free-sources.manager';
import { queryKeyOf } from '../utilities/deep-job-query-planner.utility';
import type { FreeDiscoveryService } from '../../free-discovery/services/free-discovery.service';

const outcome = {
  hits: [
    {
      url: 'https://lemonde.fr/a',
      title: 'A',
      snippet: 's',
      publishedAt: '2026-11-20T09:30:00.000Z',
      language: 'fr',
      source: FreeSourceId.GDELT,
      query: 'solar power',
      country: 'FR',
    },
    {
      url: 'https://small.example.org/b',
      title: 'B',
      snippet: 's',
      publishedAt: null,
      language: null,
      source: FreeSourceId.MARGINALIA,
      query: 'solar power',
      country: null,
    },
  ],
  used: [FreeSourceId.GDELT, FreeSourceId.MARGINALIA],
  failed: [],
};
const NOTHING = { hits: [], providersUsed: [] };

describe('DeepJobFreeSourcesManager', () => {
  it('hands the planner language and country to the service and marks each hit with its source', async () => {
    const search = vi.fn().mockResolvedValue(outcome);
    const manager = new DeepJobFreeSourcesManager({ search } as unknown as FreeDiscoveryService);
    const found = await manager.run({
      queries: ['solar power'],
      meta: { [queryKeyOf('solar power')]: { language: 'fr', country: 'FR', sourceType: null } },
      seedHosts: ['example.org'],
    });
    expect(search).toHaveBeenCalledWith({
      queries: [{ query: 'solar power', language: 'fr', country: 'FR' }],
      seedHosts: ['example.org'],
    });
    expect(found.providersUsed).toEqual(['FREE:GDELT', 'FREE:MARGINALIA']);
    expect(found.hits.map((hit) => [hit.providerKind, hit.sourceType, hit.language])).toEqual([
      ['FREE:GDELT', ResearchSourceType.NEWS, 'fr'],
      ['FREE:MARGINALIA', ResearchSourceType.BLOG, 'fr'],
    ]);
  });

  it('gives nothing, and never throws, when the service is missing, fails or has no queries', async () => {
    await expect(
      new DeepJobFreeSourcesManager().run({ queries: ['x'], meta: {}, seedHosts: [] }),
    ).resolves.toEqual(NOTHING);
    const broken = new DeepJobFreeSourcesManager({
      search: vi.fn().mockRejectedValue(new Error('boom')),
    } as unknown as FreeDiscoveryService);
    await expect(broken.run({ queries: ['x'], meta: {}, seedHosts: [] })).resolves.toEqual(NOTHING);
    const none = new DeepJobFreeSourcesManager({
      search: vi.fn(),
    } as unknown as FreeDiscoveryService);
    await expect(none.run({ queries: [], meta: {}, seedHosts: [] })).resolves.toEqual(NOTHING);
  });
});
