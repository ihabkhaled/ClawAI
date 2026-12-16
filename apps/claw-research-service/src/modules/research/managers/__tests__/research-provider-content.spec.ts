import { describe, expect, it, type Mock, vi } from 'vitest';

import { ProviderSelectionMode } from '../../../../common/enums/provider-selection-mode.enum';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { SearchExecutionMode } from '../../../../common/enums/search-execution-mode.enum';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { SearchProviderRunStatus } from '../../../../common/enums/search-provider-run-status.enum';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ResearchEvidenceStoreService } from '../../services/research-evidence-store.service';
import { MultiQuerySearchManager } from '../multi-query-search.manager';
import { ResearchManager } from '../research.manager';
import type { CachedSettingsReader } from '@claw/shared-settings';
import type { SearchExecutionService } from '../../../search/services/search-execution.service';
import type { SearchExecutionResult } from '../../../search/types/search-execution-result.types';
import type { SearchResult } from '../../../search/types/search.types';
import type { EvidenceBundle } from '../../types/evidence-bundle.types';

const noPlatforms = {} as never;

const prose = (chars: number): string =>
  'The committee published its findings on energy prices and inflation. '.repeat(
    Math.ceil(chars / 68),
  );

const hit = (url: string, pageText?: string): SearchResult => ({
  id: url,
  title: `T ${url}`,
  url,
  snippet: `snippet of ${url}`,
  publishedAt: null,
  freshness: null,
  score: 0.9,
  providerKind: SearchProviderKind.EXA,
  ...(pageText === undefined ? {} : { pageText }),
});

const answer = (results: SearchResult[]): SearchExecutionResult => ({
  runId: 'search-run',
  providerId: 'p1',
  providerName: 'Exa',
  providerKind: SearchProviderKind.EXA,
  selectionMode: ProviderSelectionMode.AUTO,
  mode: SearchExecutionMode.AUTO_ALL,
  providers: [
    {
      name: 'Exa',
      kind: 'EXA',
      status: SearchProviderRunStatus.OK,
      latencyMs: 1,
      resultCount: results.length,
      errorCode: null,
    },
  ],
  fallbackUsed: false,
  attemptedProviders: ['Exa'],
  searchRequestCount: 1,
  query: 'q',
  results,
  latencyMs: 1,
});

async function run(
  results: SearchResult[],
  options: { reader?: CachedSettingsReader; mayUse?: boolean } = {},
) {
  const search = {
    findGoogleProvider: vi.fn(async () => null),
    executeCached: vi.fn(async () => answer(results)),
    executeExpansion: vi.fn(async () => null),
  };
  const fetchPage: Mock = vi.fn(async (_u: string, dto: { url: string }) => ({
    url: dto.url,
    finalUrl: dto.url,
    httpStatus: 200,
    mimeType: 'text/html',
    title: `Fetched ${dto.url}`,
    content: `Fetched body for ${dto.url}`,
    links: [],
    byteSize: 100,
    cacheHit: false,
    latencyMs: 1,
    servedBy: 'HTTP_PLAIN',
  }));
  const mayUseProviderText: Mock = vi.fn(async () => options.mayUse ?? true);
  const runs = {
    create: vi.fn(async () => ({ id: 'run-1' })),
    update: vi.fn(async (id: string, data: object) => ({ id, ...data })),
  };
  const searchService = search as unknown as SearchExecutionService;
  const manager = new ResearchManager(
    runs as never,
    searchService,
    { fetchPage, mayUseProviderText } as never,
    { extract: vi.fn() } as never,
    {
      record: vi.fn(async () => {}),
      reserve: vi.fn(async () => null),
      settle: vi.fn(async () => {}),
    } as never,
    { crawl: vi.fn(async () => []) } as never,
    { analyze: vi.fn(() => []) } as never,
    new MultiQuerySearchManager(searchService, noPlatforms),
    new ResearchEvidenceStoreService({
      createMany: vi.fn(async (rows: unknown[]) => rows.length),
      findRecentByThread: vi.fn(async () => []),
    } as never),
    undefined,
    undefined,
    undefined,
    undefined,
    options.reader,
  );
  await manager.run('u1', {
    intent: 'energy prices',
    workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
    threadId: 't1',
    depth: 1,
  });
  const bundle = (runs.update.mock.calls.at(-1)?.[1] as { bundle: EvidenceBundle }).bundle;
  const fetched = fetchPage.mock.calls.map((call) => (call[1] as { url: string }).url);
  return { bundle, fetched, mayUseProviderText };
}

describe('provider page text stands in for a page read (research.useProviderContent)', () => {
  it('a long real text from Exa counts as the page: nothing is fetched for it', async () => {
    const text = prose(3000);
    const { bundle, fetched, mayUseProviderText } = await run([
      hit('https://a.example/long', text),
    ]);

    expect(fetched).toEqual([]);
    expect(mayUseProviderText).toHaveBeenCalledWith('https://a.example/long');
    const page = bundle.items.find((item) => item.url === 'https://a.example/long');
    expect(page?.source).toBe('fetch');
    expect(page?.snippet.startsWith('The committee published')).toBe(true);
    // Nothing was fetched here, so nothing is claimed about how.
    expect(page?.fetch).toBeUndefined();
    expect(bundle.stats?.pagesRead).toBe(1);
  });

  it('a short text is not enough: the page is still fetched', async () => {
    const { fetched } = await run([hit('https://a.example/short', prose(400))]);
    expect(fetched).toEqual(['https://a.example/short']);
  });

  it('a "turn on JavaScript" wall is not the page: it is fetched', async () => {
    const wall = 'Please enable JavaScript to view this page. '.repeat(40);
    const { fetched } = await run([hit('https://a.example/wall', wall)]);
    expect(fetched).toEqual(['https://a.example/wall']);
  });

  it('a hit with no provider text is fetched as before', async () => {
    const { fetched } = await run([hit('https://a.example/none')]);
    expect(fetched).toEqual(['https://a.example/none']);
  });

  it('a URL the fetch path would refuse (domain policy or robots.txt) is fetched the normal way, which refuses it', async () => {
    const { fetched } = await run([hit('https://a.example/robots', prose(3000))], {
      mayUse: false,
    });
    expect(fetched).toEqual(['https://a.example/robots']);
  });

  it('with the setting off every page is fetched and the provider is never asked about robots', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.useProviderContent', 'false'),
    ]);
    const { fetched, mayUseProviderText } = await run(
      [hit('https://a.example/long', prose(3000))],
      {
        reader,
      },
    );
    expect(fetched).toEqual(['https://a.example/long']);
    expect(mayUseProviderText).not.toHaveBeenCalled();
  });

  it('raising the minimum above the text length sends the page back to a fetch', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.providerContentMinChars', '6000'),
    ]);
    const { fetched } = await run([hit('https://a.example/mid', prose(3000))], { reader });
    expect(fetched).toEqual(['https://a.example/mid']);
  });

  it('mixes both: the long text is used, the thin hit is fetched', async () => {
    const { fetched, bundle } = await run([
      hit('https://a.example/long', prose(3000)),
      hit('https://b.example/thin', prose(200)),
    ]);
    expect(fetched).toEqual(['https://b.example/thin']);
    expect(bundle.items.filter((item) => item.source === 'fetch')).toHaveLength(2);
  });
});
