import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import type { ResearchPort } from '../../contracts/ports/highlight-research.port';
import type {
  HighlightResearchNoteInput,
  HighlightResearchQuery,
} from '../../contracts/types/highlight-research.types';
import {
  HIGHLIGHT_RESEARCH_MAX_RESULTS,
  HIGHLIGHT_RESEARCH_MODE,
  HIGHLIGHT_RESEARCH_PLATFORM_USER,
  HIGHLIGHT_RESEARCH_RUNS_PATH,
  HIGHLIGHT_RESEARCH_TIMEOUT_MS,
  HIGHLIGHT_RESEARCH_WORKFLOW,
} from '../constants/highlight-research.constants';
import { highlightResearchRunReplySchema } from '../schemas/highlight-research-reply.schema';
import { toHighlightResearchNotes } from '../utilities/highlight-research-note.utility';
import { sanitizeHighlightQuery } from '../utilities/highlight-research-query.utility';

/**
 * ResearchPort: research-service SEARCH_ONLY, platform-paid under its own platform user. The query
 * is sanitized again here, so no caller can put an address into a research intent. Every title and
 * snippet is cleaned before it is returned. Any failure is an empty list. Never logs a query.
 */
@Injectable()
export class HighlightResearchClient implements ResearchPort {
  private readonly logger = new Logger(HighlightResearchClient.name);

  async search(request: HighlightResearchQuery): Promise<HighlightResearchNoteInput[]> {
    const query = sanitizeHighlightQuery(request.query);
    if (query === null || request.signal.aborted) return [];
    const app = AppConfig.get();
    const url = `${app.RESEARCH_SERVICE_URL}${HIGHLIGHT_RESEARCH_RUNS_PATH}`;
    try {
      assertSafeRequestUrl(url, declaredHost(app.RESEARCH_SERVICE_URL));
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}`,
          'x-request-id': `hl-research:${request.jobId}`,
        },
        body: JSON.stringify({
          userId: HIGHLIGHT_RESEARCH_PLATFORM_USER,
          intent: query,
          searchQuery: query,
          workflow: HIGHLIGHT_RESEARCH_WORKFLOW,
          mode: HIGHLIGHT_RESEARCH_MODE,
          maxResults: HIGHLIGHT_RESEARCH_MAX_RESULTS,
          ...(request.language === null ? {} : { languages: [request.language] }),
        }),
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(HIGHLIGHT_RESEARCH_TIMEOUT_MS),
        ]),
      });
      if (!response.ok) {
        this.logger.warn(`search jobId=${request.jobId} status=${String(response.status)}`);
        return [];
      }
      const parsed = highlightResearchRunReplySchema.safeParse(
        await response.json().catch(() => null),
      );
      return parsed.success ? toHighlightResearchNotes(query, parsed.data.bundle.items) : [];
    } catch {
      this.logger.warn(`search jobId=${request.jobId} got no answer`);
      return [];
    }
  }
}
