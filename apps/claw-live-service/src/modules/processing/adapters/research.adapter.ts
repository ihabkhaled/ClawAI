import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { withoutLinksOrMarkup } from '../../../common/utilities/plain-text.utility';
import {
  CONTEXT_MAX_SOURCES,
  CONTEXT_RESEARCH_MAX_RESULTS,
  CONTEXT_RESEARCH_TIMEOUT_MS,
  CONTEXT_RESEARCH_WORKFLOW,
  CONTEXT_SOURCE_EXCERPT_CHARS,
} from '../constants/context-brief.constants';
import {
  RESEARCH_MAX_RESULTS,
  RESEARCH_PLATFORM_USER,
  RESEARCH_RUNS_PATH,
  RESEARCH_SNIPPET_MAX_CHARS,
  RESEARCH_TIMEOUT_MS,
} from '../constants/processing.constants';
import { researchRunReplySchema } from '../schemas/processing.schemas';
import type { ContextResearchRequest, ContextSource } from '../types/context-brief.types';
import type { WebNote } from '../types/processing.types';
import { readableTitle } from '../utilities/context-brief.utility';
import { webHost } from '../utilities/stream-prompt.utility';

/**
 * research-service `POST /api/v1/internal/research/runs` (Service auth, SEARCH_ONLY) for the
 * summarizer's context search (2026-11-24). Platform-paid under `RESEARCH_PLATFORM_USER`. Returns
 * title, snippet and host only: a URL never reaches a prompt, so a card can never carry one.
 * Any failure is an empty list; the feed never waits on, or fails for, research.
 */
@Injectable()
export class LiveResearchClient {
  private readonly logger = new Logger(LiveResearchClient.name);

  async search(query: string, requestId: string): Promise<WebNote[]> {
    const items = await this.run(
      {
        intent: query,
        workflow: 'SEARCH_ONLY',
        mode: 'compressed',
        maxResults: RESEARCH_MAX_RESULTS,
      },
      requestId,
      RESEARCH_TIMEOUT_MS,
    );
    return items.slice(0, RESEARCH_MAX_RESULTS).map((item) => ({
      query,
      title: item.title,
      snippet: item.excerpt.slice(0, RESEARCH_SNIPPET_MAX_CHARS).trim(),
      host: item.host,
    }));
  }

  /** The context research: many queries at once, the pages read, longer excerpts. */
  async deepSearch(request: ContextResearchRequest): Promise<ContextSource[]> {
    const [primary, ...expansions] = request.queries;
    if (primary === undefined) return [];
    const items = await this.run(
      {
        intent: primary,
        searchQuery: primary,
        queries: expansions,
        depth: request.depth,
        languages: request.languages,
        workflow: CONTEXT_RESEARCH_WORKFLOW,
        mode: 'detailed',
        maxResults: CONTEXT_RESEARCH_MAX_RESULTS,
      },
      request.requestId,
      CONTEXT_RESEARCH_TIMEOUT_MS,
    );
    return items
      .filter((item) => item.excerpt.trim() !== '')
      .slice(0, CONTEXT_MAX_SOURCES)
      .map((item) => ({
        ...item,
        excerpt: item.excerpt.slice(0, CONTEXT_SOURCE_EXCERPT_CHARS).trim(),
      }));
  }

  /** One platform-paid run; any failure is an empty list. */
  private async run(
    body: Record<string, unknown>,
    requestId: string,
    timeoutMs: number,
  ): Promise<ContextSource[]> {
    const app = AppConfig.get();
    const url = `${app.RESEARCH_SERVICE_URL}${RESEARCH_RUNS_PATH}`;
    try {
      assertSafeRequestUrl(url, declaredHost(app.RESEARCH_SERVICE_URL));
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}`,
          'x-request-id': requestId,
        },
        body: JSON.stringify({ userId: RESEARCH_PLATFORM_USER, ...body }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        this.logger.warn(`research ${requestId} answered ${String(response.status)}`);
        return [];
      }
      const parsed = researchRunReplySchema.safeParse(await response.json().catch(() => null));
      if (!parsed.success) return [];
      return parsed.data.bundle.items.flatMap((item) => {
        const host = webHost(item.url);
        // The one door for web text: no link or markup from a page may reach a prompt, a card or
        // an export (a planted link would otherwise pass the "the source had it" check).
        const title = withoutLinksOrMarkup(readableTitle(item.title ?? ''));
        if (host === null || title === '') return [];
        // Without `www.` a host is a name, not a link, in a Markdown or PDF export.
        return [
          { title, host: host.replace(/^www\./u, ''), excerpt: withoutLinksOrMarkup(item.snippet) },
        ];
      });
    } catch {
      this.logger.warn(`research ${requestId} failed`);
      return [];
    }
  }
}
