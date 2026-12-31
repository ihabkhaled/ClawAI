import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  BRAVE_CONTEXT_HEALTH_MAX_TOKENS,
  BRAVE_CONTEXT_HEALTH_MAX_TOKENS_PER_URL,
  BRAVE_CONTEXT_SNIPPET_MAX_CHARS,
  BRAVE_DEFAULT_COUNTRY,
  BRAVE_LLM_CONTEXT_PATH,
  BRAVE_SEARCH_API_DEFAULT_BASE,
  BRAVE_SEARCH_COUNTRIES,
  BRAVE_SEARCH_PATH,
  HEALTH_CHECK_TIMEOUT_MS,
  PROVIDER_PAGE_TEXT_MAX_CHARS,
  SERPAPI_COUNTRY_PATTERN,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import {
  braveContextReplySchema,
  braveContextRowSchema,
  braveReplySchema,
  braveRowSchema,
} from '../schemas/provider-reply.schema';
import { bravePassages, braveSourceAge, usesLlmContext } from '../utilities/brave-context.utility';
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
import { braveFreshnessOf, publishedRangeOf } from '../utilities/search-date-filter.utility';
import { describeSecretBearingFailureForLog } from '../../../common/utilities/describe-fetch-failure.utility';

@Injectable()
export class BraveAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.BRAVE;

  private readonly logger = new Logger(BraveAdapter.name);

  constructor(@Optional() private readonly settings?: CachedSettingsReader) {}

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      return { healthy: false, latencyMs: 0, errorMessage: 'Brave requires apiKey' };
    }
    const start = Date.now();
    try {
      const response = await fetch(this.healthUrl(context), {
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
      this.logger.warn(`Brave health check failed: ${describeSecretBearingFailureForLog(error)}`);
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      throw new Error('Brave requires apiKey in provider credentials');
    }

    const start = Date.now();
    const llmContext = usesLlmContext(context.publicConfig);
    const url = llmContext
      ? this.contextUrl(context.baseUrl, request.query, request.maxResults, this.countryOf(request))
      : this.webUrl(context.baseUrl, request.query, request.maxResults, this.countryOf(request));
    const freshness = braveFreshnessOf(
      publishedRangeOf(request.filters),
      new Date().toISOString().slice(0, 10),
    );
    if (freshness !== null) {
      url.searchParams.set('freshness', freshness);
    }
    await context.onNetworkCall?.();
    const response = await fetch(url, {
      headers: this.buildHeaders(context),
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw await failedSearchError(SearchProviderKind.BRAVE, 'Brave', response);
    }

    const results = llmContext
      ? await this.contextResults(response, request.maxResults)
      : await this.webResults(response, request.maxResults);
    return { results, latencyMs: Date.now() - start };
  }

  /** LLM Context: the passages of each page are its text, their start is its snippet. */
  private async contextResults(response: Response, maxResults: number): Promise<SearchResult[]> {
    const rows = await readProviderRows(
      'Brave',
      response,
      braveContextReplySchema,
      braveContextRowSchema,
    );
    return rows.slice(0, maxResults).map((item, index) => {
      const passages = bravePassages(item.snippets);
      return {
        id: sha1Short(item.url),
        title: item.title ?? item.url,
        url: item.url,
        snippet: passages === '' ? null : passages.slice(0, BRAVE_CONTEXT_SNIPPET_MAX_CHARS),
        ...(passages === '' ? {} : { pageText: passages.slice(0, PROVIDER_PAGE_TEXT_MAX_CHARS) }),
        ...braveSourceAge(item.source?.age),
        score: 1 - index / Math.max(1, maxResults),
        providerKind: SearchProviderKind.BRAVE,
        raw: { url: item.url, title: item.title },
      };
    });
  }

  private async webResults(response: Response, maxResults: number): Promise<SearchResult[]> {
    const rows = await readProviderRows('Brave', response, braveReplySchema, braveRowSchema);
    return rows.map((item, index) => ({
      id: sha1Short(item.url),
      title: item.title ?? item.profile?.long_name ?? item.url,
      url: item.url,
      snippet: item.description ?? null,
      publishedAt: item.page_age ?? null,
      freshness: item.age ?? null,
      score: 1 - index / Math.max(1, maxResults),
      providerKind: SearchProviderKind.BRAVE,
      raw: item,
    }));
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

  private healthUrl(context: SearchAdapterContext): URL {
    return usesLlmContext(context.publicConfig)
      ? this.contextUrl(context.baseUrl, 'ping', 1, BRAVE_DEFAULT_COUNTRY, {
          total: BRAVE_CONTEXT_HEALTH_MAX_TOKENS,
          perUrl: BRAVE_CONTEXT_HEALTH_MAX_TOKENS_PER_URL,
        })
      : this.webUrl(context.baseUrl, 'ping', 1, BRAVE_DEFAULT_COUNTRY);
  }

  private webUrl(baseUrl: string, query: string, count: number, country: string): URL {
    const params = new URLSearchParams({
      q: query,
      count: String(count),
      search_lang: 'en',
      country,
    });
    return this.requestUrl(baseUrl, BRAVE_SEARCH_PATH, params);
  }

  private contextUrl(
    baseUrl: string,
    query: string,
    count: number,
    country: string,
    tokens = this.tokenBudget(),
  ): URL {
    const params = new URLSearchParams({
      q: query,
      count: String(count),
      maximum_number_of_urls: String(count),
      maximum_number_of_tokens: String(tokens.total),
      maximum_number_of_tokens_per_url: String(tokens.perUrl),
      search_lang: 'en',
      country,
    });
    return this.requestUrl(baseUrl, BRAVE_LLM_CONTEXT_PATH, params);
  }

  private tokenBudget(): { total: number; perUrl: number } {
    const { braveContextMaxTokens, braveContextMaxTokensPerUrl } =
      researchSettingsRegistry.settings;
    return {
      total: readResearchSetting(this.settings, braveContextMaxTokens),
      perUrl: readResearchSetting(this.settings, braveContextMaxTokensPerUrl),
    };
  }

  private requestUrl(baseUrl: string, path: string, params: URLSearchParams): URL {
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : BRAVE_SEARCH_API_DEFAULT_BASE;
    // `root` is the operator-configured base URL or this adapter's own default
    // literal — the BASE, never the request being built — so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(`${root}${path}?${params.toString()}`, declaredHost(root));
  }

  private buildHeaders(context: SearchAdapterContext): Record<string, string> {
    return {
      Accept: 'application/json',
      'X-Subscription-Token': context.credentials.apiKey ?? '',
    };
  }
}
