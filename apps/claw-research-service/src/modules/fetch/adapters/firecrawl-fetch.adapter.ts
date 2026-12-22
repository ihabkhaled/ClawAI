import { Injectable } from '@nestjs/common';

import { FETCH_DEFAULT_TIMEOUT_MS } from '../../../common/constants/fetch.constants';
import { resolvePinnedAddress } from '../../../common/utilities/dns-guard.utility';
import { assertSafeOutboundUrl } from '../../../common/utilities/url-safety.utility';
import { FetchStrategyKind } from '../../../generated/prisma';
import {
  buildSidecarResult,
  postSidecarJson,
  resolveSidecarBaseUrl,
} from '../utilities/sidecar-client.utility';
import type { FetchStrategyAdapter } from './fetch-strategy-adapter.interface';
import type { FetchRequest, FetchResult } from '../types/fetch.types';
import type { FirecrawlScrapeResponse } from '../types/sidecar.types';

/**
 * Sidecar (ADR-121, compose profile `firecrawl`, seeded DISABLED): a
 * self-hosted Firecrawl API (`POST /v2/scrape`). The heaviest option (five
 * containers, capped at 4.6 GB together), so it is the last renderer before
 * the reader proxy and only exists when its profile is started. Self-hosted: no Firecrawl cloud key,
 * no page leaves this deployment.
 *
 * Never ask it for `markdown`: its converter runs on the API's only event loop, and one 17 MB
 * sitemap froze that API for 17 minutes (prod 2026-12-22). We extract from the raw HTML anyway.
 */
@Injectable()
export class FirecrawlFetchAdapter implements FetchStrategyAdapter {
  readonly kind = FetchStrategyKind.FIRECRAWL;

  async fetchPage(request: FetchRequest): Promise<FetchResult> {
    const startedAt = Date.now();
    const target = assertSafeOutboundUrl(request.url, { allowPrivateHosts: false });
    // The sidecar resolves the name itself, so a name pointing inside is refused here.
    await resolvePinnedAddress(target.hostname, { allowPrivate: false });
    const timeoutMs = request.timeoutMs ?? FETCH_DEFAULT_TIMEOUT_MS;
    const baseUrl = resolveSidecarBaseUrl(FetchStrategyKind.FIRECRAWL, request.strategyConfig);
    const reply = await postSidecarJson<FirecrawlScrapeResponse>(
      baseUrl,
      '/v2/scrape',
      {
        url: target.href,
        formats: ['rawHtml'],
        onlyMainContent: false,
        timeout: timeoutMs,
      },
      timeoutMs,
    );
    const data = reply.data;
    if (reply.success !== true || data === undefined) {
      throw new Error(`Firecrawl failed: ${reply.error ?? 'no data'}`);
    }
    return buildSidecarResult({
      requestedUrl: request.url,
      finalUrl: data.metadata?.url ?? data.metadata?.sourceURL ?? target.href,
      httpStatus: data.metadata?.statusCode ?? 200,
      html: data.rawHtml ?? null,
      markdown: null,
      title: data.metadata?.title ?? null,
      startedAt,
    });
  }
}
