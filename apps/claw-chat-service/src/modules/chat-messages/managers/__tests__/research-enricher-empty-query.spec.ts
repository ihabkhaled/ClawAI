import { describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { ResearchEnricherManager } from '../research-enricher.manager';

describe('ResearchEnricherManager.enrichForOrchestration with nothing typed', () => {
  it('searches nothing and records why, instead of skipping silently', async () => {
    const enricher = new ResearchEnricherManager({ emitResearchProgress: vi.fn() } as never);
    const result = await enricher.enrichForOrchestration({
      mode: ResearchMode.SEARCH_EXTRACT,
      query: '  ',
      userToken: 'token',
      threadId: 'thread-1',
    } as never);
    expect(result.systemPrompt).toBe('');
    expect(result.transcript?.warnings).toEqual(['research.noQuery']);
    expect(result.transcript?.searchRequestCount).toBe(0);
  });
});
