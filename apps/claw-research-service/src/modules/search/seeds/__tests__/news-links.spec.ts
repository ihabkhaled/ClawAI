import { describe, expect, it, vi } from 'vitest';

import { DeepJobSearchManager } from '../../../deep-research/managers/deep-job-search.manager';
import { isRedirectLink } from '../../../deep-research/utilities/deep-job-news-link.utility';
import { genericItems, genericRows } from '../../utilities/generic-http-rows.utility';
import { parseGenericMapping } from '../../utilities/generic-http-config.utility';
import { publicConfigFor } from '../../utilities/provider-from-template.utility';
import { SEARCH_PROVIDER_TEMPLATE_SEEDS } from '../search-provider-template.seed';
import {
  NEWS_ARTICLE_ADDRESS,
  NEWS_NEW_LINK,
  NEWS_OLD_LINK,
  VENDOR_REPLIES,
} from './vendor-reply.fixtures';

/**
 * Serpent News answers with news.google.com redirect links. The Deep research job must turn each into the article address
 * (decoding an older id, fetching a newer one through the safe fetch path) and drop one it cannot resolve, before anything is
 * ranked or read. This proves it end to end from the seeded template and its recorded reply.
 */
const seed = SEARCH_PROVIDER_TEMPLATE_SEEDS.find((row) => row.slug === 'serpent-news');
const mapping = parseGenericMapping(
  publicConfigFor(seed?.config ?? { publicConfig: {} }, undefined, undefined),
);

const hitOf = (url: string) => ({
  url,
  canonicalKey: url,
  host: new URL(url).hostname,
  title: 'T',
  snippet: 'S',
  query: 'q',
  score: 1,
  providerKind: 'GENERIC_HTTP',
  publishedAt: null,
});

describe('Serpent News links', () => {
  it('reads the list under results.articles and every address is a news redirect', () => {
    expect(mapping?.response.itemsPath).toBe('results.articles');
    const items = genericItems(VENDOR_REPLIES['serpent-news'], mapping as never);
    expect(items).toHaveLength(3);
    const rows = genericRows(items ?? [], mapping as never);
    expect(rows.map((row) => row.url)).toEqual([NEWS_OLD_LINK, NEWS_NEW_LINK]);
    expect(rows.every((row) => isRedirectLink(row.url))).toBe(true);
  });

  it('resolves them before reading: an older id by decoding, a newer one by one safe fetch, the rest dropped', async () => {
    const fetchPage = vi.fn(async (_user: string, { url }: { url: string }) =>
      url === NEWS_NEW_LINK
        ? { finalUrl: 'https://two.example/b', content: 'x' }
        : { finalUrl: 'https://news.google.com/rss/articles/still-a-wrapper', content: 'x' },
    );
    const manager = new DeepJobSearchManager(
      {} as never,
      { fetchPage } as never,
      {} as never,
      {} as never,
    );
    const unresolvable = 'https://news.google.com/articles/CBMiNOTRESOLVABLE';
    const plain = 'https://plain.example/story';
    const resolved = await (
      manager as unknown as {
        withArticleAddresses: (
          context: unknown,
          tunables: { newsResolvePerSlice: number },
          hits: unknown[],
        ) => Promise<Array<{ url: string }>>;
      }
    ).withArticleAddresses(
      { job: { userId: 'user-1' } },
      { newsResolvePerSlice: 5 },
      [NEWS_OLD_LINK, NEWS_NEW_LINK, unresolvable, plain].map(hitOf),
    );
    expect(resolved.map((hit) => hit.url)).toEqual([
      NEWS_ARTICLE_ADDRESS,
      'https://two.example/b',
      plain,
    ]);
    // The older id cost no request; the newer and the unresolvable one went through the safe fetch, each once.
    expect(fetchPage.mock.calls.map((call) => call[1].url)).toEqual([NEWS_NEW_LINK, unresolvable]);
    expect(resolved.some((hit) => isRedirectLink(hit.url))).toBe(false);
  });
});
