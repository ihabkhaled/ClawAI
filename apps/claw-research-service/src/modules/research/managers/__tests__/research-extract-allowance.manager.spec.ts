import { vi } from 'vitest';

import { createFeatureLedgerFake } from '../../../../common/services/__tests__/support/feature-ledger.fake';
import { ResearchUsageService } from '../../../../common/services/research-usage.service';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { ProviderSelectionMode } from '../../../../common/enums/provider-selection-mode.enum';
import { ResearchManager } from '../research.manager';
import type { EvidenceBundle } from '../../types/evidence-bundle.types';

vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: vi.fn(() => ({})) } }));

/**
 * A plan's LIMITED WEB_EXTRACT allowance refuses the extraction. Verified on the local stack 2026-11-30 before the
 * fix: LIMITED 1 a month, two runs extracted 6 pages (auth refused to count 5 of them and nobody listened).
 */
describe('research WEB_EXTRACT allowance', () => {
  const PAGES = 3;

  const world = (limits: Record<string, number>) => {
    const ledger = createFeatureLedgerFake(limits);
    const extract = vi.fn((_html: string, url: string) => ({
      profile: 'ARTICLE',
      title: 'Extracted',
      text: `Extracted text of ${url}`,
      structured: {},
      warnings: [],
    }));
    const runs = {
      create: vi.fn(async () => ({ id: 'run-1' })),
      update: vi.fn(async (id: string, data: object) => ({ id, ...data })),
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
        results: Array.from({ length: PAGES }, (_, index) => ({
          id: `s${String(index)}`,
          title: 'Result',
          url: `https://site${String(index)}.example.com/page`,
          snippet: 'Snippet',
          publishedAt: null,
          freshness: null,
          score: 0.9,
          providerKind: SearchProviderKind.OLLAMA_WEB,
          raw: {},
        })),
      })),
    };
    const fetch = {
      fetchPage: vi.fn(async (_userId: string, dto: { url: string }) => ({
        url: dto.url,
        finalUrl: dto.url,
        httpStatus: 200,
        mimeType: 'text/html',
        title: 'Fetched',
        content: `<p>body of ${dto.url}</p>`,
        rawHtml: `<p>body of ${dto.url}</p>`,
        links: [],
        byteSize: 20,
        cacheHit: false,
        latencyMs: 1,
      })),
    };
    const manager = new ResearchManager(
      runs as never,
      search as never,
      fetch as never,
      { extract } as never,
      new ResearchUsageService(ledger.adapter as never),
      {} as never,
      { analyze: vi.fn(() => []) } as never,
      {} as never,
      { persistInBackground: vi.fn(), loadThreadSources: vi.fn(async () => []) } as never,
    );
    const run = async (): Promise<EvidenceBundle> => {
      await manager.run('user-1', {
        intent: 'compare these',
        workflow: ResearchWorkflowKind.SEARCH_FETCH_EXTRACT,
      });
      return (runs.update.mock.calls.at(-1)?.[1] as unknown as { bundle: EvidenceBundle }).bundle;
    };
    return { ledger, extract, runs, run };
  };

  it('extracts only what the allowance covers, keeps the pages read and says why', async () => {
    const { ledger, extract, run } = world({ WEB_EXTRACT: 1 });

    const bundle = await run();

    expect(extract).toHaveBeenCalledTimes(1);
    expect(ledger.used('WEB_EXTRACT')).toBe(1);
    expect(ledger.held()).toBe(0);
    expect(bundle.items).toHaveLength(PAGES);
    expect(bundle.warnings.join(' ')).toContain('web extraction allowance');
  });

  it('extracts nothing, and does not claim it did, once the allowance is spent', async () => {
    const { extract, run } = world({ WEB_EXTRACT: 0 });

    const bundle = await run();

    expect(extract).not.toHaveBeenCalled();
    expect(bundle.toolsUsed).not.toContain('web_extract');
    expect(bundle.warnings.join(' ')).toContain('web extraction allowance');
  });

  it('spends one unit per page extracted on a plan with no limit', async () => {
    const { ledger, extract, run } = world({});

    const bundle = await run();

    expect(extract).toHaveBeenCalledTimes(PAGES);
    expect(ledger.used('WEB_EXTRACT')).toBe(PAGES);
    expect(ledger.held()).toBe(0);
    expect(bundle.toolsUsed).toContain('web_extract');
  });

  it('holds the unit before the work', async () => {
    const { ledger, extract, run } = world({});
    const heldAtWork: number[] = [];
    extract.mockImplementation(() => {
      heldAtWork.push(ledger.held());
      return { profile: 'ARTICLE', title: 't', text: 'x', structured: {}, warnings: [] };
    });

    await run();

    expect(heldAtWork).toEqual(Array.from({ length: PAGES }, () => 1));
  });

  it.each([
    [
      'our extractor throws',
      (): never => {
        throw new Error('parser failed');
      },
    ],
    [
      'it returns no text',
      () => ({ profile: 'ARTICLE', title: null, text: '', structured: {}, warnings: [] }),
    ],
  ])('costs nothing when %s', async (_case, behaviour) => {
    const { ledger, extract, run } = world({ WEB_EXTRACT: 1 });
    extract.mockImplementation(behaviour as never);

    await run();

    // Released each time, so every page could still be tried against a limit of one.
    expect(extract).toHaveBeenCalledTimes(PAGES);
    expect(ledger.used('WEB_EXTRACT')).toBe(0);
    expect(ledger.held()).toBe(0);
  });
});
