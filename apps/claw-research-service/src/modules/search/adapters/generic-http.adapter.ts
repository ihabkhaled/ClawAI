import { Injectable, Logger } from '@nestjs/common';
import { PinnedEgressError, pinnedFetch } from '@claw/shared-utilities';

import { HEALTH_CHECK_TIMEOUT_MS } from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import {
  GENERIC_DEFAULT_OUT_OF_CREDIT,
  GENERIC_DEFAULT_RATE_LIMITED,
  GENERIC_DEFAULT_RETRYABLE,
  GENERIC_HEALTH_DEFAULT_QUERY,
  GENERIC_PROVIDER_NAME,
} from '../constants/generic-http.constants';
import {
  GenericHttpFailure,
  GenericHttpSearchError,
  genericStatusError,
} from '../errors/generic-http-search.error';
import { buildGenericCall, planGenericCalls } from '../utilities/generic-http-request.utility';
import { genericBaseUrlError, parseGenericMapping } from '../utilities/generic-http-config.utility';
import { readGenericPath } from '../utilities/generic-http-path.utility';
import { genericItems, genericRows } from '../utilities/generic-http-rows.utility';
import {
  readReplyBody,
  replyCarriesError,
  unreadableReply,
} from '../utilities/provider-reply.utility';
import type { SearchAdapter } from './search-adapter.interface';
import type { GenericHttpMapping } from '../schemas/generic-http-mapping.schema';
import type { GenericCall, GenericRow } from '../types/generic-http.types';
import type {
  ProviderHealthResult,
  SearchAdapterContext,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '../types/search.types';
import { describeSecretBearingFailureForLog } from '../../../common/utilities/describe-fetch-failure.utility';

/**
 * The adapter of a GENERIC_HTTP row: one adapter for any search API, driven only by the row's
 * `publicConfig.mapping`. It sends nothing the mapping did not name, evaluates nothing, and never puts
 * the key anywhere but the header or query parameter the mapping names.
 *
 * Safety: https and a public host only, the connection pinned to a checked address (a name that turns
 * private after the check cannot move it), no redirect, the reply capped and JSON only, every field
 * hostile text cut to a size, every result address http(s). Every error leaves here as a fixed
 * sentence: the URL (which can hold the key), the headers and the provider's reply never do.
 */
@Injectable()
export class GenericHttpAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.GENERIC_HTTP;

  private readonly logger = new Logger(GenericHttpAdapter.name);

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    const start = Date.now();
    try {
      const mapping = this.mappingOf(context);
      const request: SearchRequest = {
        query: mapping.health?.query ?? GENERIC_HEALTH_DEFAULT_QUERY,
        maxResults: 1,
      };
      const call = buildGenericCall(mapping, context.baseUrl, this.keyOf(context, mapping), {
        request,
        query: request.query,
        count: 1,
        pageValue: mapping.paging.style === 'NONE' ? null : this.firstPageValue(mapping),
        path: mapping.health?.path,
      });
      const response = await this.send(call, mapping, HEALTH_CHECK_TIMEOUT_MS);
      const replyBody = await readReplyBody(response);
      this.assertBodyCode(replyBody, mapping);
      // A search that answers has its list; a separate health path may answer in any shape that is not an error.
      const readable =
        mapping.health?.path === undefined
          ? genericItems(replyBody, mapping) !== null
          : replyBody !== null && !replyCarriesError(replyBody);
      return readable
        ? { healthy: true, latencyMs: Date.now() - start }
        : {
            healthy: false,
            latencyMs: Date.now() - start,
            errorMessage: unreadableReply(GENERIC_PROVIDER_NAME).message,
          };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(
        `Custom provider health check failed: ${describeSecretBearingFailureForLog(error)}`,
      );
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    const start = Date.now();
    const mapping = this.mappingOf(context);
    const key = this.keyOf(context, mapping);
    const rows: GenericRow[] = [];
    const seen = new Set<string>();
    const warnings: string[] = [];
    for (const step of planGenericCalls(mapping, request)) {
      let page: GenericRow[];
      let announced = false;
      try {
        await context.onNetworkCall?.(step.billedPages);
        announced = true;
        const call = buildGenericCall(mapping, context.baseUrl, key, {
          request,
          query: request.query,
          count: step.count,
          pageValue: step.pageValue,
        });
        page = await this.rowsOf(await this.send(call, mapping, context.timeoutMs), mapping);
      } catch (error) {
        // A later page failing keeps the pages already read; the first page failing fails the call.
        if (rows.length === 0) {
          throw error;
        }
        if (announced) {
          context.onNetworkCallUnpaid?.();
        }
        warnings.push(
          `${GENERIC_PROVIDER_NAME} stopped early: ${error instanceof Error ? error.message : 'failed'}`,
        );
        break;
      }
      const fresh = page.filter((row) => !seen.has(row.url));
      for (const row of fresh) {
        seen.add(row.url);
        rows.push(row);
      }
      if (fresh.length === 0 || rows.length >= request.maxResults) {
        break;
      }
    }
    const results = rows.slice(0, request.maxResults).map((row, index) => ({
      id: sha1Short(row.url),
      title: row.title ?? row.url,
      url: row.url,
      snippet: row.snippet ?? null,
      publishedAt: row.publishedAt ?? null,
      freshness: row.publishedAt ?? null,
      score: 1 - index / Math.max(1, request.maxResults),
      providerKind: SearchProviderKind.GENERIC_HTTP,
    })) satisfies SearchResult[];
    return warnings.length === 0
      ? { results, latencyMs: Date.now() - start }
      : { results, latencyMs: Date.now() - start, warnings };
  }

  /** The mapping, checked again here: a row saved by an older build or edited in the database is not trusted. */
  private mappingOf(context: SearchAdapterContext): GenericHttpMapping {
    const mapping = parseGenericMapping(context.publicConfig);
    if (mapping === null) {
      throw new GenericHttpSearchError(
        GenericHttpFailure.BLOCKED,
        `${GENERIC_PROVIDER_NAME} mapping is not valid`,
      );
    }
    if (genericBaseUrlError(context.baseUrl) !== null) {
      throw new GenericHttpSearchError(
        GenericHttpFailure.BLOCKED,
        `${GENERIC_PROVIDER_NAME} base URL is not a public https address`,
      );
    }
    return mapping;
  }

  private keyOf(context: SearchAdapterContext, mapping: GenericHttpMapping): string {
    const key = context.credentials.apiKey ?? '';
    if (mapping.auth.in !== 'NONE' && key.length === 0) {
      throw new GenericHttpSearchError(
        GenericHttpFailure.BLOCKED,
        `${GENERIC_PROVIDER_NAME} requires apiKey in provider credentials`,
      );
    }
    return key;
  }

  private firstPageValue(mapping: GenericHttpMapping): number {
    const { paging } = mapping;
    if (paging.style === 'PAGE') {
      return paging.firstPage ?? 1;
    }
    return paging.style === 'OFFSET' ? 0 : 1;
  }

  /** Sends one call; the answer is returned only when it is a 2xx JSON reply. Never a raw error. */
  private async send(
    call: GenericCall,
    mapping: GenericHttpMapping,
    timeoutMs: number,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await pinnedFetch(
        call.url,
        {
          method: call.method,
          headers: call.headers,
          body: call.body,
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'error',
        },
        { httpsOnly: true },
      );
    } catch (error) {
      throw this.safeNetworkError(error);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw this.statusError(response.status, mapping);
    }
    if (!/json/iu.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel();
      throw unreadableReply(GENERIC_PROVIDER_NAME);
    }
    return response;
  }

  private async rowsOf(response: Response, mapping: GenericHttpMapping): Promise<GenericRow[]> {
    const body = await readReplyBody(response);
    this.assertBodyCode(body, mapping);
    const items = genericItems(body, mapping);
    if (items === null) {
      throw unreadableReply(GENERIC_PROVIDER_NAME);
    }
    return genericRows(items, mapping);
  }

  /**
   * A vendor that answers 200 and says the outcome in a number of the reply (the mapping names where): out of credit and
   * rate limited become the same typed errors a status would. Any other value, or a missing one, changes nothing.
   */
  private assertBodyCode(body: unknown, mapping: GenericHttpMapping): void {
    const rule = mapping.errors?.bodyCode;
    if (rule === undefined) {
      return;
    }
    const code = readGenericPath(body, rule.path);
    if (typeof code !== 'number') {
      return;
    }
    if (rule.outOfCredit?.includes(code) === true) {
      throw genericStatusError(GenericHttpFailure.OUT_OF_CREDIT, code);
    }
    if (rule.rateLimited?.includes(code) === true) {
      throw genericStatusError(GenericHttpFailure.RATE_LIMITED, code);
    }
  }

  /** The status the mapping classed as out of credit, rate limited or retryable, else a plain HTTP failure. */
  private statusError(status: number, mapping: GenericHttpMapping): GenericHttpSearchError {
    const errors = mapping.errors;
    if ((errors?.outOfCredit ?? GENERIC_DEFAULT_OUT_OF_CREDIT).includes(status)) {
      return genericStatusError(GenericHttpFailure.OUT_OF_CREDIT, status);
    }
    if ((errors?.rateLimited ?? GENERIC_DEFAULT_RATE_LIMITED).includes(status)) {
      return genericStatusError(GenericHttpFailure.RATE_LIMITED, status);
    }
    if ((errors?.retryable ?? GENERIC_DEFAULT_RETRYABLE).includes(status)) {
      return genericStatusError(GenericHttpFailure.RETRYABLE, status);
    }
    return new GenericHttpSearchError(
      GenericHttpFailure.HTTP_ERROR,
      `${GENERIC_PROVIDER_NAME} search failed: HTTP ${String(status)}`,
      status,
    );
  }

  /** The transport's own text can name the host or the address: only a fixed sentence goes on. */
  private safeNetworkError(error: unknown): Error {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      const timeout = new Error(`${GENERIC_PROVIDER_NAME} timed out`);
      timeout.name = 'TimeoutError';
      return timeout;
    }
    return error instanceof PinnedEgressError
      ? new GenericHttpSearchError(
          GenericHttpFailure.BLOCKED,
          `${GENERIC_PROVIDER_NAME} request was refused by the address guard`,
        )
      : new GenericHttpSearchError(
          GenericHttpFailure.UNREACHABLE,
          `${GENERIC_PROVIDER_NAME} network error`,
        );
  }
}
