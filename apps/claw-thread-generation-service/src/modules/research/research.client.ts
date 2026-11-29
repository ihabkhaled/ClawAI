import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../app/config/app.config';
import type { ResearchLocale } from '../generation/types/article-brief.types';
import { stableJson } from '../generation/utilities/stable-json.utility';

const researchRunSchema = z.object({
  id: z.string(),
  status: z.string(),
  bundle: z.record(z.string(), z.unknown()),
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
}
