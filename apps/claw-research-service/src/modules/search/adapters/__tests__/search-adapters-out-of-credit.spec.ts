import { type Mock, vi } from 'vitest';

import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import {
  GenericHttpFailure,
  type GenericHttpSearchError,
} from '../../errors/generic-http-search.error';
import { breakerCooldownOf } from '../../utilities/breaker-cooldown.utility';
import { httpStatusOf } from '../../utilities/classify-search-error.utility';
import { isOutOfCreditAnswer } from '../../utilities/provider-out-of-credit.utility';
import { SearchProviderCreditService } from '../../services/search-provider-credit.service';
import { BraveAdapter } from '../brave.adapter';
import { ExaAdapter } from '../exa.adapter';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { OllamaWebSearchAdapter } from '../ollama-web.adapter';
import { SerpApiAdapter } from '../serpapi.adapter';
import { TavilyAdapter } from '../tavily.adapter';
import type { SearchAdapter } from '../search-adapter.interface';
import { SEARCH_BREAKER_QUOTA_COOLDOWN_MS } from '../../../../common/constants/search.constants';

/**
 * Each vendor's own "my account is empty" answer, from its public documentation (see provider-out-of-credit.utility),
 * becomes the typed out-of-credit error; its speed-limit answers and ordinary failures stay what they were.
 */
global.fetch = vi.fn();

type Case = {
  name: string;
  build: () => SearchAdapter;
  kind: SearchProviderKind;
  label: string;
  credit: Array<{ status: number; body: string }>;
  notCredit: Array<{ status: number; body: string }>;
};

const CASES: Case[] = [
  {
    name: 'SerpAPI',
    build: () => new SerpApiAdapter(),
    kind: SearchProviderKind.SERPAPI,
    label: 'SerpApi',
    credit: [{ status: 429, body: '{"error":"Your account has run out of searches."}' }],
    notCredit: [
      { status: 429, body: '{"error":"Your account hourly throughput limit exceeded."}' },
      { status: 401, body: '{"error":"Invalid API key."}' },
      { status: 503, body: '' },
    ],
  },
  {
    name: 'Brave',
    build: () => new BraveAdapter(),
    kind: SearchProviderKind.BRAVE,
    label: 'Brave',
    credit: [
      {
        status: 429,
        body: '{"type":"ErrorResponse","error":{"code":"QUOTA_LIMITED","status":429}}',
      },
      { status: 402, body: '' },
    ],
    notCredit: [
      {
        status: 429,
        body: '{"type":"ErrorResponse","error":{"code":"RATE_LIMITED","status":429}}',
      },
      { status: 422, body: '{}' },
    ],
  },
  {
    name: 'Tavily',
    build: () => new TavilyAdapter(),
    kind: SearchProviderKind.TAVILY,
    label: 'Tavily',
    credit: [
      { status: 432, body: '' },
      { status: 433, body: '' },
    ],
    notCredit: [
      { status: 429, body: '' },
      { status: 401, body: '' },
    ],
  },
  {
    name: 'Exa',
    build: () => new ExaAdapter(),
    kind: SearchProviderKind.EXA,
    label: 'Exa',
    credit: [{ status: 402, body: '{"tag":"NO_MORE_CREDITS"}' }],
    notCredit: [{ status: 429, body: '{"tag":"RATE_LIMIT_EXCEEDED"}' }],
  },
  {
    name: 'Firecrawl',
    build: () => new FirecrawlAdapter(),
    kind: SearchProviderKind.FIRECRAWL,
    label: 'Firecrawl',
    credit: [{ status: 402, body: '{"error":"Payment required"}' }],
    notCredit: [{ status: 429, body: '{"error":"rate limit"}' }],
  },
  {
    name: 'Ollama web',
    build: () => new OllamaWebSearchAdapter(),
    kind: SearchProviderKind.OLLAMA_WEB,
    label: 'Ollama web',
    credit: [{ status: 402, body: '' }],
    notCredit: [{ status: 500, body: '' }],
  },
];

const context = {
  baseUrl: 'https://vendor.example',
  credentials: { apiKey: 'test-key' },
  publicConfig: {},
  timeoutMs: 1000,
  onNetworkCall: vi.fn(async () => {}),
};
const request = { query: 'q', maxResults: 5 };

async function failure(adapter: SearchAdapter, status: number, body: string): Promise<unknown> {
  (global.fetch as Mock).mockResolvedValue(new Response(body, { status }));
  try {
    await adapter.search(request, context);
  } catch (error) {
    return error;
  }
  throw new Error('the search answered');
}

describe.each(CASES)('$name out of credit', (testCase) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('recognises its own out-of-credit answer as the typed error, reported as HTTP 402', async () => {
    for (const { status, body } of testCase.credit) {
      const error = await failure(testCase.build(), status, body);
      expect(SearchProviderCreditService.isOutOfCredit(error), `${String(status)} ${body}`).toBe(
        true,
      );
      expect((error as GenericHttpSearchError).failure).toBe(GenericHttpFailure.OUT_OF_CREDIT);
      expect((error as Error).message).toBe(`${testCase.label} search failed: HTTP 402`);
      // The breaker takes the long quota cool-down for it.
      const cooldown = breakerCooldownOf(
        { openedAt: 0, cooldownMs: 0 },
        httpStatusOf(error),
        false,
        1_000_000,
      );
      expect(cooldown).toBe(SEARCH_BREAKER_QUOTA_COOLDOWN_MS);
    }
  });

  it('leaves a speed limit and an ordinary failure exactly as they were', async () => {
    for (const { status, body } of testCase.notCredit) {
      const error = await failure(testCase.build(), status, body);
      expect(SearchProviderCreditService.isOutOfCredit(error)).toBe(false);
      expect((error as Error).message).toBe(
        `${testCase.label} search failed: HTTP ${String(status)}`,
      );
    }
  });

  it('never puts any of the vendor reply into the error', async () => {
    const [first] = testCase.credit;
    const error = await failure(
      testCase.build(),
      first?.status ?? 402,
      'secret-looking text from the vendor',
    );
    expect((error as Error).message).not.toContain('secret-looking');
  });
});

describe('isOutOfCreditAnswer', () => {
  it('needs the body words for SerpAPI and Brave 429, and only the status for the others', () => {
    expect(isOutOfCreditAnswer(SearchProviderKind.SERPAPI, 429, null)).toBe(false);
    expect(isOutOfCreditAnswer(SearchProviderKind.SERPAPI, 429, 'RUN OUT OF SEARCHES')).toBe(true);
    expect(isOutOfCreditAnswer(SearchProviderKind.BRAVE, 429, 'RATE_LIMITED')).toBe(false);
    expect(isOutOfCreditAnswer(SearchProviderKind.BRAVE, 429, 'QUOTA_LIMITED')).toBe(true);
    expect(isOutOfCreditAnswer(SearchProviderKind.TAVILY, 432, null)).toBe(true);
    expect(isOutOfCreditAnswer(SearchProviderKind.EXA, 402, null)).toBe(true);
    expect(isOutOfCreditAnswer(SearchProviderKind.SEARXNG, 402, null)).toBe(false);
    expect(isOutOfCreditAnswer(SearchProviderKind.GENERIC_HTTP, 402, null)).toBe(false);
  });
});
