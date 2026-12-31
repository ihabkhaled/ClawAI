import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  HEALTH_CHECK_TIMEOUT_MS,
  TAVILY_API_DEFAULT_BASE,
  TAVILY_SEARCH_PATH,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { tavilyReplySchema, tavilyRowSchema } from '../schemas/provider-reply.schema';
import { readProviderRows } from '../utilities/provider-reply.utility';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import { failedSearchError } from '../utilities/provider-out-of-credit.utility';
import type { SearchAdapter } from './search-adapter.interface';
import type {
  ProviderHealthResult,
  SearchAdapterContext,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '../types/search.types';

import { publishedRangeOf } from '../utilities/search-date-filter.utility';
import { describeSecretBearingFailureForLog } from '../../../common/utilities/describe-fetch-failure.utility';

@Injectable()
export class TavilyAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.TAVILY;

  private readonly logger = new Logger(TavilyAdapter.name);

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      return { healthy: false, latencyMs: 0, errorMessage: 'Tavily requires apiKey' };
    }
    const start = Date.now();
    try {
      const body = JSON.stringify({
        api_key: context.credentials.apiKey,
        query: 'ping',
        max_results: 1,
      });
      const response = await fetch(this.buildUrl(context.baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      const latencyMs = Date.now() - start;
      return response.ok
        ? { healthy: true, latencyMs }
        : {
            healthy: false,
            latencyMs,
            errorMessage: `HTTP ${response.status}`,
          };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Tavily health check failed: ${describeSecretBearingFailureForLog(error)}`);
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      throw new Error('Tavily requires apiKey in provider credentials');
    }
    const start = Date.now();
    const range = publishedRangeOf(request.filters);
    const body = JSON.stringify({
      ...(range.from === null ? {} : { start_date: range.from }),
      ...(range.to === null ? {} : { end_date: range.to }),
      api_key: context.credentials.apiKey,
      query: request.query,
      max_results: request.maxResults,
      search_depth: (request.filters?.['searchDepth'] as string | undefined) ?? 'basic',
      include_answer: Boolean(request.filters?.['includeAnswer'] ?? false),
      include_domains: (request.filters?.['includeDomains'] as string[] | undefined) ?? [],
      exclude_domains: (request.filters?.['excludeDomains'] as string[] | undefined) ?? [],
    });
    await context.onNetworkCall?.();
    const response = await fetch(this.buildUrl(context.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw await failedSearchError(SearchProviderKind.TAVILY, 'Tavily', response);
    }
    const rows = await readProviderRows('Tavily', response, tavilyReplySchema, tavilyRowSchema);
    const results: SearchResult[] = rows.map((item, index) => ({
      id: sha1Short(item.url),
      title: item.title ?? item.url,
      url: item.url,
      snippet: item.content ?? null,
      publishedAt: item.published_date ?? null,
      freshness: null,
      score: item.score ?? 1 - index / Math.max(1, request.maxResults),
      providerKind: SearchProviderKind.TAVILY,
      raw: item,
    }));
    return { results, latencyMs: Date.now() - start };
  }

  private buildUrl(baseUrl: string): URL {
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : TAVILY_API_DEFAULT_BASE;
    // `root` is the operator-configured base URL or this adapter's own default
    // literal — the BASE, never the request being built — so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(`${root}${TAVILY_SEARCH_PATH}`, declaredHost(root));
  }
}
