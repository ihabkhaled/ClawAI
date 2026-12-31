import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BraveAdapter } from '../brave.adapter';
import { ExaAdapter } from '../exa.adapter';
import { FirecrawlAdapter } from '../firecrawl.adapter';
import { SearxngAdapter } from '../searxng.adapter';
import { SerpApiAdapter } from '../serpapi.adapter';
import { TavilyAdapter } from '../tavily.adapter';
import type { SearchAdapterContext } from '../../types/search.types';

// Made of two words on purpose: nothing here has the shape of a real key. The line break is what a bad paste stores.
const PASTED_KEY = 'pasted\nwrongly';

const context = {
  baseUrl: 'https://vendor.example',
  credentials: { apiKey: PASTED_KEY },
  publicConfig: {},
  timeoutMs: 1_000,
} as SearchAdapterContext;

describe('a search adapter health check that fails', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['Brave', new BraveAdapter()],
    ['Exa', new ExaAdapter()],
    ['Firecrawl', new FirecrawlAdapter()],
    ['SearXNG', new SearxngAdapter()],
    ['SerpApi', new SerpApiAdapter()],
    ['Tavily', new TavilyAdapter()],
  ])(
    '%s logs that it failed and never the driver text, which quotes the key',
    async (_, adapter) => {
      // What the runtime itself says about a key it cannot put in a header.
      vi.stubGlobal('fetch', async () => {
        new Headers({ 'x-key': PASTED_KEY });
      });
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});

      const result = await adapter.healthCheck(context);

      expect(result.healthy).toBe(false);
      const logged = warn.mock.calls.flat().join(' ');
      expect(logged).toContain('health check failed: TypeError');
      expect(logged).not.toContain('pasted');
      expect(logged).not.toContain('wrongly');
    },
  );
});
