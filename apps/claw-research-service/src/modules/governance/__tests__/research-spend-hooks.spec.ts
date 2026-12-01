import { vi } from 'vitest';

import { createFeatureLedgerFake } from '../../../common/services/__tests__/support/feature-ledger.fake';
import { ResearchUsageService } from '../../../common/services/research-usage.service';
import { ResearchUsageLease } from '../../../common/utilities/research-usage-lease.utility';
import { ProviderSelectionMode } from '../../../common/enums/provider-selection-mode.enum';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { ResearchManager } from '../../research/managers/research.manager';
import { buildGovernance, planRow } from './governance-harness';
import type { EvidenceBundle } from '../../research/types/evidence-bundle.types';

vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn(() => ({})) } }));

const PAGES = 2;

/** The real run manager, usage service and governor; the network edges are fakes. */
const world = (maxDepth: number) => {
  const governance = buildGovernance({ plans: [planRow({ maxDepth })] });
  const usage = new ResearchUsageService(createFeatureLedgerFake({}).adapter as never);
  const runs = {
    create: vi.fn(async () => ({ id: 'run-1' })),
    update: vi.fn(async (id: string, data: object) => ({ id, ...data })),
  };
  const results = Array.from({ length: PAGES }, (_, index) => ({
    id: `s${String(index)}`,
    title: 'Result',
    url: `https://site${String(index)}.example.com/page`,
    snippet: 'Snippet',
    publishedAt: null,
    freshness: null,
    score: 0.9,
    providerKind: SearchProviderKind.OLLAMA_WEB,
    raw: {},
  }));
  const multiQuery = {
    run: vi.fn(async () => ({
      items: [],
      providerSelection: {
        providerId: null,
        providerName: null,
        providerKind: null,
        selectionMode: ProviderSelectionMode.AUTO,
        fallbackUsed: false,
        attemptedProviders: [],
      },
    })),
  };
  const search = {
    execute: vi.fn(async () => ({
      providerId: 'p',
      providerName: 'Search',
      providerKind: SearchProviderKind.OLLAMA_WEB,
      selectionMode: ProviderSelectionMode.AUTO,
      fallbackUsed: false,
      providers: [],
      attemptedProviders: ['Search'],
      results,
    })),
  };
  const manager = new ResearchManager(
    runs as never,
    search as never,
    {
      fetchPage: vi.fn(async (_userId: string, dto: { url: string }) => ({
        url: dto.url,
        finalUrl: dto.url,
        httpStatus: 200,
        mimeType: 'text/html',
        title: 'Fetched',
        content: `body of ${dto.url}`,
        rawHtml: `<p>body of ${dto.url}</p>`,
        links: [],
        byteSize: 20,
        cacheHit: false,
        latencyMs: 1,
      })),
    } as never,
    {
      extract: vi.fn((_html: string, url: string) => ({
        profile: 'ARTICLE',
        title: 'Extracted',
        text: `Extracted text of ${url}`,
        structured: {},
        warnings: [],
      })),
    } as never,
    usage,
    {} as never,
    { analyze: vi.fn(() => []) } as never,
    multiQuery as never,
    { persistInBackground: vi.fn(), loadThreadSources: vi.fn(async () => []) } as never,
    governance.governor,
    governance.spend,
  );
  const bundle = (): EvidenceBundle =>
    (runs.update.mock.calls.at(-1)?.[1] as unknown as { bundle: EvidenceBundle }).bundle;
  return { ...governance, manager, bundle, multiQuery };
};

describe('research cost hooks and the depth bound inside a real run', () => {
  it('runs at the granted depth and says in the bundle that it was lowered', async () => {
    const { manager, bundle, multiQuery } = world(2);

    await manager.run('user-1', {
      intent: 'compare these',
      workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
      depth: 5,
      threadId: 'thread-1',
    });

    const state = multiQuery.run.mock.calls[0] as unknown as [string, { depth: number }, object];
    expect(state[1].depth).toBe(2);
    expect(state[2]).toMatchObject({ depth: 2, expansionCap: 3 });
    expect(bundle().warnings[0]).toBe(
      'Research depth was limited to level 2: your plan allows research up to this depth.',
    );
  });

  it('counts each page it extracted in the run row', async () => {
    const { manager, ledger } = world(4);

    await manager.run('user-1', {
      intent: 'compare these',
      workflow: ResearchWorkflowKind.SEARCH_FETCH_EXTRACT,
    });

    expect(ledger.runs.get('run:run-1')).toMatchObject({ pageExtracts: PAGES, failed: false });
    expect(ledger.direct.size).toBe(0);
  });

  it.each([
    ['CONSUME', [2]],
    ['RELEASE', []],
  ] as const)('a provider lease settled %s reports %j units', async (outcome, expected) => {
    const consumed: number[] = [];
    const lease = new ResearchUsageLease(
      { reserve: vi.fn(async () => null), settle: vi.fn() },
      'user-1',
      'WEB_SEARCH',
      'run:provider',
      (units) => consumed.push(units),
    );
    await lease.take();
    await lease.take();

    await lease.settle(outcome);
    await lease.settle('CONSUME');

    expect(consumed).toEqual(expected);
  });
});
