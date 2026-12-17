import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  BRAVE_DEFAULT_COUNTRY,
  BRAVE_SEARCH_API_DEFAULT_BASE,
  BRAVE_SEARCH_COUNTRIES,
  BRAVE_SEARCH_PATH,
  HEALTH_CHECK_TIMEOUT_MS,
  SERPAPI_COUNTRY_PATTERN,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { braveReplySchema, braveRowSchema } from '../schemas/provider-reply.schema';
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

@Injectable()
export class BraveAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.BRAVE;

  private readonly logger = new Logger(BraveAdapter.name);

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      return { healthy: false, latencyMs: 0, errorMessage: 'Brave requires apiKey' };
    }
    const start = Date.now();
    try {
      const response = await fetch(this.buildUrl(context.baseUrl, 'ping', 1), {
        headers: this.buildHeaders(context),
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      const latencyMs = Date.now() - start;
      return response.ok
        ? { healthy: true, latencyMs }
        : { healthy: false, latencyMs, errorMessage: `HTTP ${response.status}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Brave health check failed: ${message}`);
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      throw new Error('Brave requires apiKey in provider credentials');
    }

    const start = Date.now();
    await context.onNetworkCall?.();
    const response = await fetch(
      this.buildUrl(context.baseUrl, request.query, request.maxResults, this.countryOf(request)),
      {
        headers: this.buildHeaders(context),
        signal: AbortSignal.timeout(context.timeoutMs),
        redirect: 'error',
      },
    );
    if (!response.ok) {
      throw await failedSearchError(SearchProviderKind.BRAVE, 'Brave', response);
    }

    const rows = await readProviderRows('Brave', response, braveReplySchema, braveRowSchema);
    const results: SearchResult[] = rows.map((item, index) => ({
      id: sha1Short(item.url),
      title: item.title ?? item.profile?.long_name ?? item.url,
      url: item.url,
      snippet: item.description ?? null,
      publishedAt: item.page_age ?? null,
      freshness: item.age ?? null,
      score: 1 - index / Math.max(1, request.maxResults),
      providerKind: SearchProviderKind.BRAVE,
      raw: item,
    }));

    return { results, latencyMs: Date.now() - start };
  }

  /**
   * The caller's `filters.country` (the same two-letter code SerpApi sends as `gl`) when Brave
   * lists it, else `us`.
   */
  private countryOf(request: SearchRequest): string {
    const country = request.filters?.['country'];
    return typeof country === 'string' &&
      SERPAPI_COUNTRY_PATTERN.test(country) &&
      BRAVE_SEARCH_COUNTRIES.has(country)
      ? country
      : BRAVE_DEFAULT_COUNTRY;
  }

  private buildUrl(
    baseUrl: string,
    query: string,
    count: number,
    country = BRAVE_DEFAULT_COUNTRY,
  ): URL {
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : BRAVE_SEARCH_API_DEFAULT_BASE;
    const params = new URLSearchParams({
      q: query,
      count: String(count),
      search_lang: 'en',
      country,
    });
    // `root` is the operator-configured base URL or this adapter's own default
    // literal — the BASE, never the request being built — so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(
      `${root}${BRAVE_SEARCH_PATH}?${params.toString()}`,
      declaredHost(root),
    );
  }

  private buildHeaders(context: SearchAdapterContext): Record<string, string> {
    return {
      Accept: 'application/json',
      'X-Subscription-Token': context.credentials.apiKey ?? '',
    };
  }
}
