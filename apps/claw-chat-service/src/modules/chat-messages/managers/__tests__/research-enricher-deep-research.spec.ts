import { describe, expect, it } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { DeepResearchSurfaceKind } from '../../enums/deep-research-surface-kind.enum';
import { runWithDeepResearchSources } from '../../utilities/deep-research-surface-scope.utility';
import { ResearchEnricherManager } from '../research-enricher.manager';

// The enricher's Deep research branches need no collaborator: they never search.
const enricher = Object.create(ResearchEnricherManager.prototype) as ResearchEnricherManager;
const scope = {
  sources: {
    jobId: 'job-1',
    result: {
      evidence: 'PACKED EVIDENCE',
      sources: [],
      mode: ResearchMode.DEEP_RESEARCH,
      searchRequestCount: 3,
      fetchRequestCount: 2,
    },
  },
  marker: { kind: DeepResearchSurfaceKind.CONSENSUS, cardId: 'c1' },
  rerun: false,
  consumed: false,
};

describe('Deep research in the research enricher', () => {
  it('hands the run the job sources, packed once, and searches nothing', async () => {
    const result = await runWithDeepResearchSources(scope, () =>
      enricher.enrich({
        mode: ResearchMode.DEEP_RESEARCH,
        query: 'q',
        userToken: 'job-sources',
      } as never),
    );

    expect(result.evidence).toBe('PACKED EVIDENCE');
  });

  it('gives the orchestration path the same evidence as its system prompt', async () => {
    const result = await runWithDeepResearchSources(scope, () =>
      enricher.enrichForOrchestration({
        mode: ResearchMode.DEEP_RESEARCH,
        query: 'q',
        userToken: 't',
      } as never),
    );

    expect(result.systemPrompt).toBe('PACKED EVIDENCE');
  });

  it('finds nothing outside the run of a job: no model, tool or helper can start a job from here', async () => {
    const plain = await enricher.enrich({
      mode: ResearchMode.DEEP_RESEARCH,
      query: 'q',
      userToken: 'real-user-token',
    } as never);
    const orchestrated = await enricher.enrichForOrchestration({
      mode: ResearchMode.DEEP_RESEARCH,
      query: 'q',
      userToken: 'real-user-token',
    } as never);

    expect(plain.evidence).toBe('');
    expect(plain.warnings?.length).toBe(1);
    expect(orchestrated.systemPrompt).toBe('');
  });
});
