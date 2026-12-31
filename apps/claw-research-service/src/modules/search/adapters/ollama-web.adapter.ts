import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  describeFetchFailure,
  describeSecretBearingFailureForLog,
} from '../../../common/utilities/describe-fetch-failure.utility';
import {
  HEALTH_CHECK_TIMEOUT_MS,
  OLLAMA_WEB_SEARCH_DEFAULT_BASE,
  OLLAMA_WEB_SEARCH_PATH,
  PROVIDER_PAGE_TEXT_MAX_CHARS,
} from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { ollamaWebReplySchema, ollamaWebRowSchema } from '../schemas/provider-reply.schema';
import {
  readProviderRows,
  readReplyText,
  unreadableReply,
} from '../utilities/provider-reply.utility';
import { stripTags } from '../../../common/utilities/html-scan.utility';
import { lazySpans } from '../../../common/utilities/lazy-span.utility';
import { trimTrailing } from '../../../common/utilities/trim-trailing.utility';
import {
  BING_RSS_DESCRIPTION_CLOSE_RE,
  BING_RSS_DESCRIPTION_OPEN_RE,
  BING_RSS_ITEM_CLOSE_RE,
  BING_RSS_ITEM_OPEN_RE,
  BING_RSS_LINK_CLOSE_RE,
  BING_RSS_LINK_OPEN_RE,
  BING_RSS_TITLE_CLOSE_RE,
  BING_RSS_TITLE_OPEN_RE,
} from '../constants/bing-rss.constants';
import { duckDuckGoResults } from '../utilities/duckduckgo-html.utility';
import { failedSearchError } from '../utilities/provider-out-of-credit.utility';
import { healthOfReply } from '../utilities/provider-reply-error.utility';
import type { SearchAdapter } from './search-adapter.interface';
import type {
  ProviderHealthResult,
  ResultSetQuality,
  SearchAdapterContext,
  SearchRequest,
  SearchResponse,
  SearchResult,
} from '../types/search.types';

@Injectable()
export class OllamaWebSearchAdapter implements SearchAdapter {
  readonly kind = SearchProviderKind.OLLAMA_WEB;

  private readonly logger = new Logger(OllamaWebSearchAdapter.name);
  private static readonly DUCKDUCKGO_HTML_URL = 'https://html.duckduckgo.com/html/';
  private static readonly BING_SEARCH_URL = 'https://www.bing.com/search';
  private static readonly QUERY_STOP_WORDS = new Set([
    'a',
    'an',
    'and',
    'are',
    'as',
    'at',
    'be',
    'browse',
    'by',
    'cite',
    'current',
    'fetch',
    'find',
    'for',
    'from',
    'give',
    'how',
    'i',
    'in',
    'is',
    'latest',
    'me',
    'of',
    'on',
    'please',
    'research',
    'search',
    'show',
    'sources',
    'summarize',
    'surf',
    'tell',
    'the',
    'to',
    'use',
    'using',
    'via',
    'web',
    'what',
    'with',
  ]);
  private static readonly LOW_RELEVANCE_BEST_SCORE = 0.52;
  private static readonly LOW_RELEVANCE_AVERAGE_TOP_SCORE = 0.34;

  async healthCheck(context: SearchAdapterContext): Promise<ProviderHealthResult> {
    const start = Date.now();
    try {
      const response = await fetch(this.buildUrl(context.baseUrl), {
        method: 'POST',
        headers: this.buildHeaders(context),
        body: JSON.stringify({ query: 'ping', max_results: 1 }),
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      if (response.ok) {
        return await healthOfReply('Ollama web search', response, start);
      }
      if (response.status === 401 || response.status === 403) {
        const fallback = await this.healthCheckBingRss();
        if (fallback.healthy) {
          return fallback;
        }
      }
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        errorMessage: `HTTP ${response.status}`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(
        `Ollama web health check failed: ${describeSecretBearingFailureForLog(error)}`,
      );
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  async search(request: SearchRequest, context: SearchAdapterContext): Promise<SearchResponse> {
    const start = Date.now();
    await context.onNetworkCall?.();
    const response = await fetch(this.buildUrl(context.baseUrl), {
      method: 'POST',
      headers: this.buildHeaders(context),
      body: JSON.stringify({ query: request.query, max_results: request.maxResults }),
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (response.ok) {
      const rows = await readProviderRows(
        'Ollama web search',
        response,
        ollamaWebReplySchema,
        ollamaWebRowSchema,
      );
      const primaryResults = this.rankByQueryRelevance(
        request.query,
        this.normalizeResults(
          rows.map((item) => ({
            title: item.title ?? item.url,
            url: item.url,
            snippet: item.content ?? null,
            // Ollama's `content` is the page's own text, so it can stand in for opening the page.
            ...(item.content === undefined || item.content === ''
              ? {}
              : { pageText: item.content.slice(0, PROVIDER_PAGE_TEXT_MAX_CHARS) }),
            raw: { ...item },
          })),
          request.maxResults,
        ),
      );
      const primaryQuality = this.measureResultSet(primaryResults);
      if (!this.isLowRelevance(primaryQuality)) {
        return { results: primaryResults, latencyMs: Date.now() - start };
      }

      this.logger.warn(
        `Ollama web search returned low-relevance results for "${request.query.slice(0, 120)}" (best=${primaryQuality.bestScore.toFixed(2)}, avgTop=${primaryQuality.averageTopScore.toFixed(2)}); trying DuckDuckGo HTML fallback`,
      );
      return this.resolveLowRelevanceFallback(request, context, start, primaryResults);
    }

    if (response.status === 401 || response.status === 403 || response.status === 429) {
      context.onNetworkCallUnpaid?.();
      return this.resolveLowRelevanceFallback(request, context, start, []);
    }

    throw await failedSearchError(SearchProviderKind.OLLAMA_WEB, 'Ollama web', response);
  }

  private buildUrl(baseUrl: string): URL {
    const root = baseUrl.length > 0 ? trimTrailing(baseUrl, '/') : OLLAMA_WEB_SEARCH_DEFAULT_BASE;
    // `root` is the operator-configured base URL or this adapter's own default
    // literal — the BASE, never the request being built — so declaring its host
    // is the connector pattern, not a URL authorising itself (TD-040).
    return assertSafeRequestUrl(`${root}${OLLAMA_WEB_SEARCH_PATH}`, declaredHost(root));
  }

  /**
   * The two keyless fallbacks are fixed literals on this class, so each call
   * declares exactly its own literal's host (TD-040). The query only ever lands
   * in the search string; it cannot move the host.
   */
  private bingUrl(params: URLSearchParams): URL {
    return assertSafeRequestUrl(
      `${OllamaWebSearchAdapter.BING_SEARCH_URL}?${params.toString()}`,
      declaredHost(OllamaWebSearchAdapter.BING_SEARCH_URL),
    );
  }

  private duckDuckGoUrl(params: URLSearchParams): URL {
    return assertSafeRequestUrl(
      `${OllamaWebSearchAdapter.DUCKDUCKGO_HTML_URL}?${params.toString()}`,
      declaredHost(OllamaWebSearchAdapter.DUCKDUCKGO_HTML_URL),
    );
  }

  private buildHeaders(context: SearchAdapterContext): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (context.credentials.apiKey !== undefined && context.credentials.apiKey.length > 0) {
      headers['Authorization'] = `Bearer ${context.credentials.apiKey}`;
    }
    return headers;
  }

  private async healthCheckBingRss(): Promise<ProviderHealthResult> {
    const start = Date.now();
    const params = new URLSearchParams({
      q: 'ping',
      format: 'rss',
    });
    try {
      const response = await fetch(this.bingUrl(params), {
        method: 'GET',
        headers: {
          'User-Agent': 'ClawAI-ResearchBot/1.0',
          Accept: 'application/rss+xml, application/xml, text/xml',
        },
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      const latencyMs = Date.now() - start;
      return response.ok
        ? { healthy: true, latencyMs }
        : {
            healthy: false,
            latencyMs,
            errorMessage: `Fallback HTTP ${response.status}`,
          };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return { healthy: false, latencyMs: Date.now() - start, errorMessage: message };
    }
  }

  /** A keyless engine costs nothing: the request is counted like any other, and never paid. */
  private async announceFree(context: SearchAdapterContext): Promise<void> {
    await context.onNetworkCall?.();
    context.onNetworkCallUnpaid?.();
  }

  private async searchBingRss(
    request: SearchRequest,
    context: SearchAdapterContext,
  ): Promise<SearchResponse> {
    const params = new URLSearchParams({
      q: request.query,
      format: 'rss',
    });
    await this.announceFree(context);
    const response = await fetch(this.bingUrl(params), {
      method: 'GET',
      headers: {
        'User-Agent': 'ClawAI-ResearchBot/1.0',
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw new Error(`Bing RSS fallback failed: HTTP ${response.status}`);
    }

    const rssXml = await readReplyText(response);
    if (rssXml === null) {
      throw unreadableReply('Bing RSS');
    }
    const parsed = this.rankByQueryRelevance(
      request.query,
      this.parseBingRssResults(rssXml, request.maxResults),
    );
    return { results: parsed, latencyMs: 0 };
  }

  /** Bing RSS is web input: items and fields are read by forward scans, never a lazy pattern. */
  private parseBingRssResults(rssXml: string, maxResults: number): SearchResult[] {
    const entries: Array<{
      title: string;
      url: string;
      snippet: string | null;
      raw: Record<string, unknown>;
    }> = [];
    for (const item of lazySpans(rssXml, BING_RSS_ITEM_OPEN_RE, BING_RSS_ITEM_CLOSE_RE)) {
      if (entries.length >= maxResults) {
        break;
      }
      const rawItem = rssXml.slice(item.start, item.end);
      const title = this.readXmlTag(rawItem, BING_RSS_TITLE_OPEN_RE, BING_RSS_TITLE_CLOSE_RE);
      const url = this.readXmlTag(rawItem, BING_RSS_LINK_OPEN_RE, BING_RSS_LINK_CLOSE_RE);
      if (title.length === 0) {
        continue;
      }
      if (url.length === 0) {
        continue;
      }
      const snippet = this.readXmlTag(
        rawItem,
        BING_RSS_DESCRIPTION_OPEN_RE,
        BING_RSS_DESCRIPTION_CLOSE_RE,
      );
      entries.push({
        title,
        url,
        snippet: snippet.length > 0 ? snippet : null,
        raw: { source: 'bing_rss_fallback' },
      });
    }
    return this.normalizeResults(entries, maxResults);
  }

  private normalizeResults(
    items: Array<{
      title: string;
      url: string;
      snippet: string | null;
      pageText?: string;
      raw: Record<string, unknown>;
    }>,
    maxResults: number,
  ): SearchResult[] {
    const rank = (index: number): number => 1 - index / Math.max(1, maxResults);
    return items.map((item, index) => ({
      id: sha1Short(item.url),
      title: item.title,
      url: item.url,
      snippet: item.snippet,
      ...(item.pageText === undefined ? {} : { pageText: item.pageText }),
      publishedAt: null,
      freshness: null,
      score: rank(index),
      providerKind: SearchProviderKind.OLLAMA_WEB,
      raw: item.raw,
    }));
  }

  private rankByQueryRelevance(query: string, results: SearchResult[]): SearchResult[] {
    const ranked = results.map((result, index) => ({
      index,
      result,
      relevance: this.scoreQueryMatch(query, result),
    }));
    ranked.sort((left, right) => {
      return right.relevance !== left.relevance
        ? right.relevance - left.relevance
        : left.index - right.index;
    });
    return ranked.map(({ result, relevance }) => ({
      ...result,
      score: relevance,
    }));
  }

  private scoreQueryMatch(query: string, result: SearchResult): number {
    const terms = this.extractQueryTerms(query);
    if (terms.length === 0) {
      return result.score;
    }
    const combinedText = this.normalizeText(
      `${result.title} ${result.snippet ?? ''} ${result.url}`,
    );
    const titleText = this.normalizeText(result.title);
    const totalWeight = terms.reduce((sum, term) => sum + this.termWeight(term), 0);
    if (totalWeight === 0) {
      return result.score;
    }

    let matchedWeight = 0;
    let matchedTitleWeight = 0;
    for (const term of terms) {
      const weight = this.termWeight(term);
      if (combinedText.includes(term)) {
        matchedWeight += weight;
      }
      if (titleText.includes(term)) {
        matchedTitleWeight += weight;
      }
    }

    const phrases = this.buildQueryPhrases(terms);
    const phraseScore =
      phrases.length === 0
        ? 0
        : phrases.filter((phrase) => combinedText.includes(phrase)).length / phrases.length;
    const bodyCoverage = matchedWeight / totalWeight;
    const titleCoverage = matchedTitleWeight / totalWeight;
    return Math.min(1, bodyCoverage * 0.7 + titleCoverage * 0.2 + phraseScore * 0.1);
  }

  private extractQueryTerms(query: string): string[] {
    const matches = this.normalizeText(query).match(/[\p{L}\p{N}][\p{L}\p{N}.+-]*/gu) ?? [];
    const unique = new Set<string>();
    for (const term of matches) {
      if (term.length < 2) {
        continue;
      }
      if (OllamaWebSearchAdapter.QUERY_STOP_WORDS.has(term)) {
        continue;
      }
      unique.add(term);
    }
    return [...unique];
  }

  private buildQueryPhrases(terms: string[]): string[] {
    const phrases: string[] = [];
    for (let index = 0; index < terms.length - 1; index += 1) {
      const current = terms.at(index);
      const next = terms.at(index + 1);
      if (current !== undefined && next !== undefined) {
        phrases.push(`${current} ${next}`);
      }
    }
    return phrases;
  }

  private termWeight(term: string): number {
    const lengthWeight = Math.min(term.length, 8) / 8;
    const digitBoost = /\d/.test(term) ? 0.35 : 0;
    return 1 + lengthWeight + digitBoost;
  }

  private normalizeText(input: string): string {
    return input
      .toLowerCase()
      .normalize('NFKD')
      .replaceAll(/\p{Mark}+/gu, '')
      .replaceAll(/[^.\p{L}\p{N}+-]+/gu, ' ')
      .trim();
  }

  private measureResultSet(results: SearchResult[]): ResultSetQuality {
    if (results.length === 0) {
      return { bestScore: 0, averageTopScore: 0 };
    }
    const top = results.slice(0, 3);
    const averageTopScore = top.reduce((sum, item) => sum + item.score, 0) / top.length;
    return {
      bestScore: results[0]?.score ?? 0,
      averageTopScore,
    };
  }

  private isLowRelevance(quality: ResultSetQuality): boolean {
    return (
      quality.bestScore < OllamaWebSearchAdapter.LOW_RELEVANCE_BEST_SCORE &&
      quality.averageTopScore < OllamaWebSearchAdapter.LOW_RELEVANCE_AVERAGE_TOP_SCORE
    );
  }

  /**
   * The two keyless engines run IN PARALLEL (ADR-210): DuckDuckGo and Bing RSS
   * are independent, so waiting for one before starting the other only adds
   * its latency. DuckDuckGo is preferred when both are good, then Bing; when
   * neither is relevant enough the weak evidence is withheld with a warning.
   * Costs one extra metered request when DuckDuckGo alone would have sufficed.
   */
  private async resolveLowRelevanceFallback(
    request: SearchRequest,
    context: SearchAdapterContext,
    start: number,
    primaryResults: SearchResult[],
  ): Promise<SearchResponse> {
    const [duckDuckGo, bing] = await Promise.allSettled([
      this.searchDuckDuckGoHtml(request, context),
      this.searchBingRss(request, context),
    ]);
    const labelled = [
      { label: 'DuckDuckGo HTML', outcome: duckDuckGo },
      { label: 'Bing RSS', outcome: bing },
    ];
    const snippet = request.query.slice(0, 120);
    for (const { label, outcome } of labelled) {
      if (outcome.status === 'rejected') {
        const message = outcome.reason instanceof Error ? outcome.reason.message : 'Unknown error';
        this.logger.warn(`${label} fallback failed for "${snippet}": ${message}`);
        continue;
      }
      const quality = this.measureResultSet(outcome.value.results);
      if (!this.isLowRelevance(quality)) {
        return { results: outcome.value.results, latencyMs: Date.now() - start };
      }
      this.logger.warn(
        `${label} fallback returned low-relevance results for "${snippet}" (best=${quality.bestScore.toFixed(2)}, avgTop=${quality.averageTopScore.toFixed(2)}); withholding weak evidence`,
      );
    }
    const warning = this.buildLowRelevanceWarning(request.query);
    if (bing.status === 'rejected' && primaryResults.length === 0) {
      const bingMessage = describeFetchFailure(bing.reason);
      return {
        results: [],
        latencyMs: Date.now() - start,
        warnings: [`${warning} Fallback search also failed: ${bingMessage}`],
      };
    }
    return { results: [], latencyMs: Date.now() - start, warnings: [warning] };
  }

  private buildLowRelevanceWarning(query: string): string {
    return `Search results were withheld because the returned pages were too weakly matched to the request: "${query.slice(0, 160)}".`;
  }

  private async searchDuckDuckGoHtml(
    request: SearchRequest,
    context: SearchAdapterContext,
  ): Promise<SearchResponse> {
    const params = new URLSearchParams({ q: request.query });
    await this.announceFree(context);
    const response = await fetch(this.duckDuckGoUrl(params), {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(context.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) {
      throw new Error(`DuckDuckGo HTML fallback failed: HTTP ${response.status}`);
    }
    const html = await readReplyText(response);
    if (html === null) {
      throw unreadableReply('DuckDuckGo HTML');
    }
    const parsed = this.rankByQueryRelevance(
      request.query,
      this.parseDuckDuckGoHtmlResults(html, request.maxResults),
    );
    return { results: parsed, latencyMs: 0 };
  }

  /** DuckDuckGo's page is web input: read by forward scans (`duckDuckGoResults`), never one pattern. */
  private parseDuckDuckGoHtmlResults(html: string, maxResults: number): SearchResult[] {
    const entries: Array<{
      title: string;
      url: string;
      snippet: string | null;
      raw: Record<string, unknown>;
    }> = [];
    for (const result of duckDuckGoResults(html)) {
      if (entries.length >= maxResults) {
        break;
      }
      const title = this.decodeHtml(result.title).trim();
      const resolvedUrl = this.unwrapDuckDuckGoUrl(result.url);
      const snippet = this.decodeHtml(result.snippet).trim();
      if (title.length === 0 || resolvedUrl.length === 0) {
        continue;
      }
      entries.push({
        title,
        url: resolvedUrl,
        snippet: snippet.length > 0 ? snippet : null,
        raw: { source: 'duckduckgo_html_fallback' },
      });
    }
    return this.normalizeResults(entries, maxResults);
  }

  private unwrapDuckDuckGoUrl(rawUrl: string): string {
    if (rawUrl.length === 0) {
      return '';
    }
    const withProtocol = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
    try {
      const url = new URL(withProtocol);
      const wrapped = url.searchParams.get('uddg');
      return wrapped === null ? withProtocol : decodeURIComponent(wrapped);
    } catch {
      return withProtocol;
    }
  }

  /** The text of the first `<tag>…</tag>` in `input` (`open`, `close`: the tag's two literals). */
  private readXmlTag(input: string, open: RegExp, close: RegExp): string {
    const first = lazySpans(input, open, close).next();
    if (first.done === true) {
      return '';
    }
    const raw = input.slice(first.value.bodyStart, first.value.bodyEnd);
    const withoutCdata = raw
      .replace(/^<!\[CDATA\[/i, '')
      .replace(/\]\]>$/i, '')
      .trim();
    return this.decodeHtml(withoutCdata).trim();
  }

  private decodeHtml(input: string): string {
    return stripTags(input, ' ')
      .replaceAll('&apos;', "'")
      .replaceAll('&quot;', '"')
      .replaceAll('&#x27;', "'")
      .replaceAll('&#39;', "'")
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
  }
}
