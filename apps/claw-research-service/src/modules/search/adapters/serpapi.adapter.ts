import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { RESEARCH_LANGUAGE_CODE_PATTERN } from '../../../common/constants/research-engine.constants';
import {
  HEALTH_CHECK_TIMEOUT_MS,
  SERPAPI_COUNTRY_PATTERN,
  SERPAPI_DEFAULT_BASE,
  SERPAPI_HL_ALIASES,
  SERPAPI_SEARCH_PATH,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { serpApiReplySchema, serpApiRowSchema } from '../schemas/provider-reply.schema';
import { readReplyBody, unreadableReply, usableRows } from '../utilities/provider-reply.utility';
import { serpApiExtraRows } from '../utilities/serpapi-extra-rows.utility';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import type { SearchAdapter } from './search-adapter.interface';
import type {
  ProviderHealthResult,
  SearchAdapterContext,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '../types/search.types';

@Injectable()
export class SerpApiAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.SERPAPI;

  private readonly logger = new Logger(SerpApiAdapter.name);

  constructor(@Optional() private readonly settings?: CachedSettingsReader) {}

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      return { healthy: false, latencyMs: 0, errorMessage: 'SerpApi requires apiKey' };
    }
    const start = Date.now();
    try {
      const response = await fetch(this.buildUrl({ query: 'ping', maxResults: 1 }, context), {
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      const latencyMs = Date.now() - start;
      return response.ok
        ? { healthy: true, latencyMs }
        : { healthy: false, latencyMs, errorMessage: `HTTP ${response.status}` };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`SerpApi health check failed: ${message}`);
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      throw new Error('SerpApi requires apiKey in provider credentials');
    }

    const start = Date.now();
    await context.onNetworkCall?.();
    const response = await fetch(this.buildUrl(request, context), {
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw new Error(`SerpApi search failed: HTTP ${response.status}`);
    }

    const body = await readReplyBody(response);
    const envelope = serpApiReplySchema.safeParse(body);
    if (!envelope.success) {
      throw unreadableReply('SerpApi');
    }
    const rows = usableRows(envelope.data, serpApiRowSchema);
    const organic: SearchResult[] = rows.map((item, index) => ({
      id: sha1Short(item.link),
      title: item.title ?? item.link,
      url: item.link,
      snippet: item.snippet ?? null,
      publishedAt: item.date ?? null,
      freshness: item.date ?? null,
      score: Math.max(
        0,
        item.position !== undefined && item.position > 0
          ? 1 - (item.position - 1) / Math.max(1, request.maxResults)
          : 1 - index / Math.max(1, request.maxResults),
      ),
      providerKind: SearchProviderKind.SERPAPI,
      raw: item,
    }));
    // The answer box and "people also ask" come in the same paid call (research.search.serpApiExtraRows).
    const extras = serpApiExtraRows(
      body,
      organic,
      readResearchSetting(this.settings, researchSettingsRegistry.settings.serpApiExtraRows),
    );

    return { results: [...organic, ...extras], latencyMs: Date.now() - start };
  }

  /**
   * `start` pages deeper into Google's results (10, 20, ...): `num` above 10 is no longer honoured. `hl` is
   * the query language when the caller knows it (`filters.language`, an ISO 639 base code).
   */
  private buildUrl(request: SearchRequest, context: SearchAdapterContext): URL {
    const baseUrl = context.baseUrl;
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : SERPAPI_DEFAULT_BASE;
    const params = new URLSearchParams({
      engine: 'google',
      q: request.query,
      num: String(request.maxResults),
      api_key: context.credentials.apiKey ?? '',
    });
    if (request.start !== undefined && request.start > 0) {
      params.set('start', String(request.start));
    }
    const language = request.filters?.['language'];
    if (typeof language === 'string' && RESEARCH_LANGUAGE_CODE_PATTERN.test(language)) {
      params.set('hl', SERPAPI_HL_ALIASES.get(language) ?? language);
    }
    const country = request.filters?.['country'];
    if (typeof country === 'string' && SERPAPI_COUNTRY_PATTERN.test(country)) {
      params.set('gl', country);
    }
    // `root` is the operator-configured base URL or this adapter's own default
    // literal — the BASE, never the request being built — so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(
      `${root}${SERPAPI_SEARCH_PATH}?${params.toString()}`,
      declaredHost(root),
    );
  }
}
