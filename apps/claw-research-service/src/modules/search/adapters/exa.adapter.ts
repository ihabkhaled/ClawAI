import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  EXA_API_DEFAULT_BASE,
  EXA_SEARCH_PATH,
  HEALTH_CHECK_TIMEOUT_MS,
  PROVIDER_PAGE_TEXT_MAX_CHARS,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { exaReplySchema, exaRowSchema } from '../schemas/provider-reply.schema';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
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
export class ExaAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.EXA;

  private readonly logger = new Logger(ExaAdapter.name);

  constructor(@Optional() private readonly settings?: CachedSettingsReader) {}

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      return { healthy: false, latencyMs: 0, errorMessage: 'Exa requires apiKey' };
    }
    const start = Date.now();
    try {
      const response = await fetch(this.buildUrl(context.baseUrl), {
        method: 'POST',
        headers: this.buildHeaders(context),
        body: JSON.stringify({ query: 'ping', numResults: 1 }),
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      const latencyMs = Date.now() - start;
      return response.ok
        ? { healthy: true, latencyMs }
        : { healthy: false, latencyMs, errorMessage: `HTTP ${response.status}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Exa health check failed: ${describeSecretBearingFailureForLog(error)}`);
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      throw new Error('Exa requires apiKey in provider credentials');
    }

    const start = Date.now();
    const range = publishedRangeOf(request.filters);
    const body = JSON.stringify({
      ...(range.from === null ? {} : { startPublishedDate: `${range.from}T00:00:00.000Z` }),
      ...(range.to === null ? {} : { endPublishedDate: `${range.to}T23:59:59.999Z` }),
      query: request.query,
      numResults: request.maxResults,
      // `auto` lets Exa pick its keyword or neural search per query; the page text is bounded by a setting, the
      // summary and the highlights stay (the snippet uses them, the text can stand in for a page read).
      type: 'auto',
      contents: {
        text: { maxCharacters: this.maxCharacters() },
        summary: true,
        highlights: { maxCharacters: 1200 },
      },
    });

    await context.onNetworkCall?.();
    const response = await fetch(this.buildUrl(context.baseUrl), {
      method: 'POST',
      headers: this.buildHeaders(context),
      body,
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw await failedSearchError(SearchProviderKind.EXA, 'Exa', response);
    }

    const rows = await readProviderRows('Exa', response, exaReplySchema, exaRowSchema);
    const results: SearchResult[] = rows.map((item, index) => ({
      id: item.id ?? sha1Short(item.url),
      title: item.title ?? item.url,
      url: item.url,
      snippet: item.summary ?? item.highlights?.join(' ... ') ?? item.text ?? null,
      ...(item.text === undefined || item.text.length === 0
        ? {}
        : { pageText: item.text.slice(0, PROVIDER_PAGE_TEXT_MAX_CHARS) }),
      publishedAt: item.publishedDate ?? null,
      freshness: item.publishedDate ?? null,
      score: item.score ?? 1 - index / Math.max(1, request.maxResults),
      providerKind: SearchProviderKind.EXA,
      raw: item,
    }));

    return { results, latencyMs: Date.now() - start };
  }

  private maxCharacters(): number {
    return readResearchSetting(this.settings, researchSettingsRegistry.settings.exaMaxCharacters);
  }

  private buildUrl(baseUrl: string): URL {
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : EXA_API_DEFAULT_BASE;
    // `root` is the operator-configured base URL or this adapter's own default
    // literal — the BASE, never the request being built — so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(`${root}${EXA_SEARCH_PATH}`, declaredHost(root));
  }

  private buildHeaders(context: SearchAdapterContext): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-api-key': context.credentials.apiKey ?? '',
    };
  }
}
