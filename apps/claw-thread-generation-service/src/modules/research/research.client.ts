import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../app/config/app.config';
import type { ResearchLocale } from '../generation/types/article-brief.types';
import { stableJson } from '../generation/utilities/stable-json.utility';
import {
  CITATION_VERIFY_PATH,
  CITATION_VERIFY_TIMEOUT_MS,
} from '../generation/constants/citation-quotes.constants';

const researchRunSchema = z.object({
  id: z.string(),
  status: z.string(),
  bundle: z.record(z.string(), z.unknown()),
});

const citationCheckSchema = z.object({
  results: z.array(z.object({ url: z.string(), status: z.string() })),
});

export type ResearchEvidence = {
  researchRunId: string;
  bundle: Record<string, unknown>;
  sha256: string;
  version: 1;
};

@Injectable()
export class ResearchClient {
  async run(
    userId: string,
    intent: string,
    correlationId: string,
    locale?: ResearchLocale,
  ): Promise<ResearchEvidence> {
    const config = AppConfig.get();
    const url = `${config.RESEARCH_SERVICE_URL}/api/v1/internal/research/runs`;
    assertSafeRequestUrl(url, declaredHost(config.RESEARCH_SERVICE_URL));

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Service ${config.INTER_SERVICE_AUTH_TOKEN}`,
          'Content-Type': 'application/json',
          'x-request-id': correlationId,
        },
        body: JSON.stringify({
          userId,
          intent,
          workflow: 'SEARCH_FETCH_EXTRACT',
          mode: 'detailed',
          correlationId,
          // Search engines read these (Google `hl`/`gl`, SearXNG `language`).
          ...(locale === undefined ? {} : { filters: { ...locale } }),
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new ServiceUnavailableException('Research service is unavailable');
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(`Research request failed (${String(response.status)})`);
    }

    const parsed = researchRunSchema.safeParse(await response.json());
    if (!parsed.success || parsed.data.status !== 'COMPLETED') {
      throw new ServiceUnavailableException('Research evidence response is invalid');
    }
    return {
      researchRunId: parsed.data.id,
      bundle: parsed.data.bundle,
      sha256: createHash('sha256').update(stableJson(parsed.data.bundle)).digest('hex'),
      version: 1,
    };
  }

  /**
   * Is each cited URL part of this run of the owner's research, and is the quote in its text (ADR-243)? Answers in
   * the order asked. Null whenever it cannot be known: an older research-service has no route, another run is a 404,
   * and an outage must never fail a generation.
   */
  async verifyCitations(
    userId: string,
    runId: string,
    citations: ReadonlyArray<{ url: string; quote: string }>,
    correlationId: string,
  ): Promise<Array<{ url: string; status: string }> | null> {
    const config = AppConfig.get();
    const url = `${config.RESEARCH_SERVICE_URL}${CITATION_VERIFY_PATH}`;
    assertSafeRequestUrl(url, declaredHost(config.RESEARCH_SERVICE_URL));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: `Service ${config.INTER_SERVICE_AUTH_TOKEN}`,
          'Content-Type': 'application/json',
          'x-request-id': correlationId,
        },
        body: JSON.stringify({ userId, runId, citations }),
        signal: AbortSignal.timeout(CITATION_VERIFY_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      const parsed = citationCheckSchema.safeParse(await response.json());
      return parsed.success ? parsed.data.results : null;
    } catch {
      return null;
    }
  }
}
