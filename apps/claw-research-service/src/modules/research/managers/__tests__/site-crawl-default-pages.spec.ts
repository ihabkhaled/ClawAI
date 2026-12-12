import { type Mock, vi } from 'vitest';

import { SiteCrawlManager } from '../site-crawl.manager';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import type { ResearchProgressPublisher } from '../research-progress-publisher.service';
import type { FetchService } from '../../../fetch/services/fetch.service';
import type { FetchResult } from '../../../fetch/types/fetch.types';
import type { ResearchTraceEntry } from '../../types/evidence-bundle.types';

// FetchService is only the injection token here: importing the real class pulls in impit's native bindings.
vi.mock('../../../fetch/services/fetch.service', () => ({ FetchService: class FetchService {} }));

function buildFetchResult(overrides: Partial<FetchResult> = {}): FetchResult {
  return {
    url: 'https://example.com/',
    finalUrl: 'https://example.com/',
    httpStatus: 200,
    mimeType: 'text/html',
    title: 'Example',
    content: 'Example homepage content',
    links: [],
    byteSize: 100,
    cacheHit: false,
    latencyMs: 5,
    ...overrides,
  };
}

const SITEMAP_URLS = Array.from(
  { length: 250 },
  (_, i) => `<url><loc>https://example.com/page-${String(i)}</loc></url>`,
).join('\n');

/**
 * `research.crawlDefaultMaxPages` (rule 76): the size of a site crawl the request did not size. It is read when the
 * crawl starts, a size the request names wins, and the fixed ceiling of 200 pages stays above both.
 */
describe('SiteCrawlManager default crawl size (research.crawlDefaultMaxPages)', () => {
  let fetchPage: Mock;

  beforeEach(() => {
    fetchPage = vi.fn((_userId: string, { url }: { url: string }) => {
      if (url === 'https://example.com/robots.txt') {
        return Promise.reject(new Error('404'));
      }
      if (url === 'https://example.com/sitemap.xml') {
        return Promise.resolve(
          buildFetchResult({
            mimeType: 'application/xml',
            content: `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${SITEMAP_URLS}</urlset>`,
          }),
        );
      }
      return Promise.resolve(buildFetchResult({ url, finalUrl: url }));
    });
  });

  async function pagesRead(stored: string | null, maxPages?: number): Promise<number> {
    const reader = await createLoadedSettingsReader(async () =>
      stored === null ? [] : [storedRow('research.crawlDefaultMaxPages', stored)],
    );
    const manager = new SiteCrawlManager(
      { fetchPage } as unknown as FetchService,
      { publish: vi.fn() } as unknown as ResearchProgressPublisher,
      reader,
    );
    const trace: ResearchTraceEntry[] = [];
    const items = await manager.crawl(
      'u1',
      'https://example.com/',
      trace,
      [],
      [],
      undefined,
      maxPages,
    );
    return items.length;
  }

  it('crawls 20 pages with no stored value, as the constant it replaced did', async () => {
    await expect(pagesRead(null)).resolves.toBe(20);
  });

  it('uses the value an admin stored when the request named no size', async () => {
    await expect(pagesRead('5')).resolves.toBe(5);
  });

  it('can be raised to its maximum of 100, still under the fixed ceiling', async () => {
    await expect(pagesRead('100')).resolves.toBe(100);
  });

  it('serves the default of 20 when the stored value is out of bounds', async () => {
    await expect(pagesRead('150')).resolves.toBe(20);
    await expect(pagesRead('0')).resolves.toBe(20);
  });

  it('ignores the setting when the request names its own size', async () => {
    await expect(pagesRead('5', 12)).resolves.toBe(12);
  });

  it('never passes the fixed ceiling of 200, whatever size the request names', async () => {
    await expect(pagesRead('5', 999)).resolves.toBe(200);
  });
});
