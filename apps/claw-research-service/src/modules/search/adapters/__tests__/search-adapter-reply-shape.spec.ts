import { type Mock, vi } from 'vitest';

import { SEARCH_REPLY_MAX_BYTES } from '../../../../common/constants/search.constants';
import { describeFetchFailure } from '../../../../common/utilities/describe-fetch-failure.utility';
import { BraveAdapter } from '../brave.adapter';
import { ExaAdapter } from '../exa.adapter';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { OllamaWebSearchAdapter } from '../ollama-web.adapter';
import { SearxngAdapter } from '../searxng.adapter';
import { SerpApiAdapter } from '../serpapi.adapter';
import { TavilyAdapter } from '../tavily.adapter';
import type { SearchAdapter } from '../search-adapter.interface';
import { jsonReply, textReply } from './support/provider-reply';

global.fetch = vi.fn();

const context = {
  baseUrl: 'https://provider.example',
  credentials: { apiKey: 'k' },
  publicConfig: {},
  timeoutMs: 1000,
};
const request = { query: 'node release', maxResults: 5 };
const good = 'https://example.com/node-release';

type Case = {
  name: string;
  adapter: SearchAdapter;
  reply: (rows: unknown) => unknown;
  addressKey: 'url' | 'link';
};

const cases: Case[] = [
  {
    name: 'Tavily',
    adapter: new TavilyAdapter(),
    reply: (rows) => ({ results: rows }),
    addressKey: 'url',
  },
  {
    name: 'Exa',
    adapter: new ExaAdapter(),
    reply: (rows) => ({ results: rows }),
    addressKey: 'url',
  },
  {
    name: 'SearXNG',
    adapter: new SearxngAdapter(),
    reply: (rows) => ({ results: rows }),
    addressKey: 'url',
  },
  {
    name: 'Brave',
    adapter: new BraveAdapter(),
    reply: (rows) => ({ grounding: { generic: rows } }),
    addressKey: 'url',
  },
  {
    name: 'SerpApi',
    adapter: new SerpApiAdapter(),
    reply: (rows) => ({ organic_results: rows }),
    addressKey: 'link',
  },
  {
    name: 'Ollama web search',
    adapter: new OllamaWebSearchAdapter(),
    reply: (rows) => ({ results: rows }),
    addressKey: 'url',
  },
  {
    name: 'Firecrawl',
    adapter: new FirecrawlAdapter(),
    reply: (rows) => ({ data: { web: rows } }),
    addressKey: 'url',
  },
];

const answer = (body: unknown): void => {
  (global.fetch as Mock).mockResolvedValue(jsonReply(body));
};

describe.each(cases)('$name reply shape', ({ name, adapter, reply, addressKey }) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const unreadable = `${name} search failed: the answer could not be read`;

  it.each<[string, unknown]>([
    ['text', 'upstream says: key sk is over quota'],
    ['null', null],
    ['a list that is an object', reply({ secret: 'internal' })],
    ['a list that is text', reply('internal text')],
  ])('refuses %s with the fixed message', async (_label, body) => {
    answer(body);

    await expect(adapter.search(request, context)).rejects.toThrow(unreadable);
  });

  it('refuses a body that is not JSON, without repeating it', async () => {
    (global.fetch as Mock).mockResolvedValue(textReply('<!DOCTYPE html> internal-host'));

    const failure = await adapter.search(request, context).catch((error: unknown) => error);

    expect(failure).toEqual(new Error(unreadable));
    expect(describeFetchFailure(failure)).toBe('It could not be processed.');
  });

  it('stops reading a body over the size limit and refuses it with the fixed message', async () => {
    const cancel = vi.fn();
    let sent = 0;
    const chunk = new Uint8Array(1024 * 1024).fill(0x20);
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += chunk.length;
          controller.enqueue(chunk);
        },
        cancel,
      }),
    });

    await expect(adapter.search(request, context)).rejects.toThrow(unreadable);

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(sent).toBeLessThanOrEqual(SEARCH_REPLY_MAX_BYTES + 2 * chunk.length);
  });

  it('skips rows without a web address and drops fields of the wrong type', async () => {
    const bad = { title: { nested: true }, content: 7, description: [], snippet: {}, score: 'x' };
    answer(
      reply([
        null,
        'row',
        { title: 'no address' },
        { [addressKey]: 42 },
        { [addressKey]: 'javascript:alert(1)' },
        { [addressKey]: good, ...bad, publishedDate: 5, published_date: 5, page_age: 5, date: 5 },
      ]),
    );

    const { results } = await adapter.search(request, context);

    expect(results.map((result) => result.url)).toEqual([good]);
    const [first] = results;
    expect(typeof first?.title).toBe('string');
    expect(first?.snippet).toBeNull();
    expect(first?.publishedAt).toBeNull();
    expect(Number.isFinite(first?.score)).toBe(true);
  });
});
