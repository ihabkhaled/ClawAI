import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ExaAdapter } from '../exa.adapter';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { SerpApiAdapter } from '../serpapi.adapter';
import type { SearchAdapterContext } from '../../types/search.types';

const context = (): SearchAdapterContext =>
  ({
    baseUrl: 'https://api.example.com',
    credentials: { apiKey: 'test-key' },
    publicConfig: {},
    timeoutMs: 5_000,
  }) as unknown as SearchAdapterContext;

const reply = (body: unknown) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Exa: type auto, bounded page text, provider text kept for a page read', () => {
  const rows = {
    results: [
      {
        url: 'https://a.example/p',
        title: 'A',
        summary: 'sum',
        text: 'x'.repeat(5000),
        highlights: ['h1', 'h2'],
      },
    ],
  };

  it('sends type auto and the registry maxCharacters (default 4000), highlights kept', async () => {
    const fetchMock = reply(rows);
    vi.stubGlobal('fetch', fetchMock);
    await new ExaAdapter().search({ query: 'q', maxResults: 10 }, context());
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [unknown, { body: string }])[1].body),
    );
    expect(body.type).toBe('auto');
    expect(body.contents.text).toEqual({ maxCharacters: 4000 });
    expect(body.contents.highlights).toEqual({ maxCharacters: 1200 });
    expect(body.contents.summary).toBe(true);
    expect(body.numResults).toBe(10);
  });

  it('a change of the setting takes effect', async () => {
    const reader = await createLoadedSettingsReader(async () => [
      storedRow('research.search.exaMaxCharacters', '9000'),
    ]);
    const fetchMock = reply(rows);
    vi.stubGlobal('fetch', fetchMock);
    await new ExaAdapter(reader).search({ query: 'q', maxResults: 10 }, context());
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [unknown, { body: string }])[1].body),
    );
    expect(body.contents.text.maxCharacters).toBe(9000);
  });

  it('keeps the summary as snippet, falls back to joined highlights, and carries the page text separately', async () => {
    vi.stubGlobal(
      'fetch',
      reply({
        results: [
          rows.results[0],
          { url: 'https://b.example/p', highlights: ['h1', 'h2'], text: 'short' },
        ],
      }),
    );
    const { results } = await new ExaAdapter().search({ query: 'q', maxResults: 10 }, context());
    expect(results[0]?.snippet).toBe('sum');
    expect(results[0]?.pageText).toHaveLength(5000);
    expect(results[1]?.snippet).toBe('h1 ... h2');
    expect(results[1]?.pageText).toBe('short');
  });
});

describe('Firecrawl: the markdown is kept as bounded page text', () => {
  it('carries the markdown and caps it at 12,000 characters', async () => {
    vi.stubGlobal(
      'fetch',
      reply({
        data: {
          web: [{ url: 'https://a.example/p', description: 'd', markdown: 'm'.repeat(20_000) }],
        },
      }),
    );
    const { results } = await new FirecrawlAdapter().search(
      { query: 'q', maxResults: 10 },
      context(),
    );
    expect(results[0]?.snippet).toBe('d');
    expect(results[0]?.pageText).toHaveLength(12_000);
  });
});

describe('SerpApi: answer_box and related_questions are extra evidence', () => {
  const body = {
    organic_results: [{ link: 'https://o.example/1', title: 'O1', snippet: 's1', position: 1 }],
    answer_box: { link: 'https://ans.example/x', title: 'Answer', answer: '42 is the answer' },
    related_questions: [
      { question: 'Why 42?', snippet: 'Because.', link: 'https://rq.example/1', title: 'RQ1' },
      { question: 'Same page?', snippet: 'dup', link: 'https://o.example/1' },
      { question: 'No link', snippet: 'x' },
      { question: 'Third', snippet: 'three', link: 'https://rq.example/3' },
    ],
  };

  it('appends the answer box first, then related questions, after the organic rows, without duplicates', async () => {
    vi.stubGlobal('fetch', reply(body));
    const { results } = await new SerpApiAdapter().search(
      { query: 'q', maxResults: 10 },
      context(),
    );
    expect(results.map((r) => r.url)).toEqual([
      'https://o.example/1',
      'https://ans.example/x',
      'https://rq.example/1',
      'https://rq.example/3',
    ]);
    expect(results[1]?.snippet).toBe('42 is the answer');
    expect(results[2]?.snippet).toBe('Why 42?: Because.');
    expect(results[1]?.score).toBeLessThan(results[0]?.score ?? 0);
  });

  it('keeps the setting a bound (2 rows) and 0 turns the extras off', async () => {
    vi.stubGlobal('fetch', reply(body));
    const two = await createLoadedSettingsReader(async () => [
      storedRow('research.search.serpApiExtraRows', '2'),
    ]);
    expect(
      (await new SerpApiAdapter(two).search({ query: 'q', maxResults: 10 }, context())).results,
    ).toHaveLength(3);
    const zero = await createLoadedSettingsReader(async () => [
      storedRow('research.search.serpApiExtraRows', '0'),
    ]);
    expect(
      (await new SerpApiAdapter(zero).search({ query: 'q', maxResults: 10 }, context())).results,
    ).toHaveLength(1);
  });

  it('a malformed extra block never drops the organic results', async () => {
    vi.stubGlobal(
      'fetch',
      reply({
        organic_results: body.organic_results,
        answer_box: 'nonsense',
        related_questions: 7,
      }),
    );
    const { results } = await new SerpApiAdapter().search(
      { query: 'q', maxResults: 10 },
      context(),
    );
    expect(results.map((r) => r.url)).toEqual(['https://o.example/1']);
  });

  it('bounds one row of text to 1,200 characters on one line', async () => {
    vi.stubGlobal(
      'fetch',
      reply({
        organic_results: [],
        answer_box: { link: 'https://a.example/x', answer: `a\n\n${'b'.repeat(3000)}` },
      }),
    );
    const { results } = await new SerpApiAdapter().search(
      { query: 'q', maxResults: 10 },
      context(),
    );
    expect(results[0]?.snippet?.length).toBe(1200);
    expect(results[0]?.snippet).not.toContain('\n');
  });

  it('still refuses an answer that is not a Google reply at all', async () => {
    vi.stubGlobal('fetch', reply('nonsense'));
    await expect(
      new SerpApiAdapter().search({ query: 'q', maxResults: 10 }, context()),
    ).rejects.toThrow();
  });
});
