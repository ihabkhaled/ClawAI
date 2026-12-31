import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  FIRECRAWL_API_DEFAULT_BASE,
  FIRECRAWL_SEARCH_PATH,
  HEALTH_CHECK_TIMEOUT_MS,
  PROVIDER_PAGE_TEXT_MAX_CHARS,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import { firecrawlRowSchema } from '../schemas/provider-reply.schema';
import { firecrawlRows } from '../utilities/firecrawl-rows.utility';
import {
  readReplyBody,
  refusedReply,
  replyCarriesError,
  unreadableReply,
  usableRows,
} from '../utilities/provider-reply.utility';
import { failedSearchError } from '../utilities/provider-out-of-credit.utility';
import { healthOfReply } from '../utilities/provider-reply-error.utility';
import type { SearchAdapter } from './search-adapter.interface';
import type {
  ProviderHealthResult,
  SearchAdapterContext,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '../types/search.types';
import { describeSecretBearingFailureForLog } from '../../../common/utilities/describe-fetch-failure.utility';

@Injectable()
export class FirecrawlAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.FIRECRAWL;

  private readonly logger = new Logger(FirecrawlAdapter.name);

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      return { healthy: false, latencyMs: 0, errorMessage: 'Firecrawl requires apiKey' };
    }
    const start = Date.now();
    try {
      const response = await fetch(this.buildUrl(context.baseUrl), {
        method: 'POST',
        headers: this.buildHeaders(context),
        body: JSON.stringify({ query: 'ping', limit: 1 }),
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      return await healthOfReply('Firecrawl', response, start);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(
        `Firecrawl health check failed: ${describeSecretBearingFailureForLog(error)}`,
      );
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      throw new Error('Firecrawl requires apiKey in provider credentials');
    }

    const start = Date.now();
    await context.onNetworkCall?.();
    const response = await fetch(this.buildUrl(context.baseUrl), {
      method: 'POST',
      headers: this.buildHeaders(context),
      body: JSON.stringify({
        query: request.query,
        limit: request.maxResults,
        scrapeOptions: { formats: ['markdown'] },
      }),
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw await failedSearchError(SearchProviderKind.FIRECRAWL, 'Firecrawl', response);
    }

    const body = await readReplyBody(response);
    const rows = firecrawlRows(body);
    if (rows === null) {
      throw unreadableReply('Firecrawl');
    }
    if (rows.length === 0 && replyCarriesError(body)) {
      throw refusedReply('Firecrawl');
    }
    const results: SearchResult[] = usableRows(rows, firecrawlRowSchema).map((item, index) => ({
      id: sha1Short(item.url),
      title: item.title ?? item.url,
      url: item.url,
      snippet: item.description ?? item.markdown ?? null,
      ...(item.markdown === undefined || item.markdown.length === 0
        ? {}
        : { pageText: item.markdown.slice(0, PROVIDER_PAGE_TEXT_MAX_CHARS) }),
      publishedAt: item.metadata?.publishedTime ?? null,
      freshness: item.metadata?.publishedTime ?? null,
      score: 1 - index / Math.max(1, request.maxResults),
      providerKind: SearchProviderKind.FIRECRAWL,
      raw: item,
    }));

    return { results, latencyMs: Date.now() - start };
  }

  private buildUrl(baseUrl: string): URL {
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : FIRECRAWL_API_DEFAULT_BASE;
    // `root` is the operator-configured base URL or this adapter's own default
    // literal — the BASE, never the request being built — so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(`${root}${FIRECRAWL_SEARCH_PATH}`, declaredHost(root));
  }

  private buildHeaders(context: SearchAdapterContext): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${context.credentials.apiKey ?? ''}`,
    };
  }
}
