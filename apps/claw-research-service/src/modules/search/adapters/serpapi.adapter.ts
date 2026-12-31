import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  HEALTH_CHECK_TIMEOUT_MS,
  SERPAPI_DEFAULT_BASE,
  SERPAPI_SEARCH_PATH,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { serpApiReplySchemaFor, serpApiRowSchema } from '../schemas/provider-reply.schema';
import { readReplyBody, unreadableReply, usableRows } from '../utilities/provider-reply.utility';
import { serpApiExtraRows } from '../utilities/serpapi-extra-rows.utility';
import {
  buildSerpApiParams,
  isPastLastPage,
  normalizeSerpApiRow,
  resolveSerpApiEngine,
  type SerpApiEngineChoice,
} from '../utilities/serpapi-engine.utility';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import { failedSearchError } from '../utilities/provider-out-of-credit.utility';
import { healthOfReply, serpApiReplyFailure } from '../utilities/provider-reply-error.utility';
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
      const choice = resolveSerpApiEngine(context.publicConfig);
      const response = await fetch(
        this.buildUrl({ query: 'ping', maxResults: 1 }, context, choice),
        {
          signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
          redirect: 'error',
        },
      );
      return await healthOfReply('SerpApi', response, start, serpApiReplyFailure);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`SerpApi health check failed: ${describeSecretBearingFailureForLog(error)}`);
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    if (context.credentials.apiKey === undefined || context.credentials.apiKey.length === 0) {
      throw new Error('SerpApi requires apiKey in provider credentials');
    }

    const choice = resolveSerpApiEngine(context.publicConfig);
    // An engine that pages by token has nothing past its first page: no call, so no paid unit and no repeat rows.
    if (isPastLastPage(choice, request)) {
      return { results: [], latencyMs: 0 };
    }

    const start = Date.now();
    await context.onNetworkCall?.();
    const response = await fetch(this.buildUrl(request, context, choice), {
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw await failedSearchError(SearchProviderKind.SERPAPI, 'SerpApi', response);
    }

    const body = await readReplyBody(response);
    const envelope = serpApiReplySchemaFor(choice.spec.resultsKey).safeParse(body);
    if (!envelope.success) {
      throw unreadableReply('SerpApi');
    }
    const failure = envelope.data.length === 0 ? serpApiReplyFailure(body) : null;
    if (failure !== null) {
      throw failure;
    }
    const rows = usableRows(
      envelope.data.map((item) => normalizeSerpApiRow(item, choice.spec)),
      serpApiRowSchema,
    );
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
    const extras = choice.spec.googleExtras
      ? serpApiExtraRows(
          body,
          organic,
          readResearchSetting(this.settings, researchSettingsRegistry.settings.serpApiExtraRows),
        )
      : [];

    return { results: [...organic, ...extras], latencyMs: Date.now() - start };
  }

  /**
   * The engine (`publicConfig.engine`, Google when missing) decides which parameters go out: `start` pages
   * deeper into Google's results (10, 20, ...) and `hl` is the query language, but another engine is sent only
   * what its own documentation lists (see `SERPAPI_ENGINES`).
   */
  private buildUrl(
    request: SearchRequest,
    context: SearchAdapterContext,
    choice: SerpApiEngineChoice,
  ): URL {
    const baseUrl = context.baseUrl;
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : SERPAPI_DEFAULT_BASE;
    const params = buildSerpApiParams(choice, request, context.credentials.apiKey ?? '');
    // `root` is the operator-configured base URL or this adapter's own default
    // literal � the BASE, never the request being built � so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(
      `${root}${SERPAPI_SEARCH_PATH}?${params.toString()}`,
      declaredHost(root),
    );
  }
}
