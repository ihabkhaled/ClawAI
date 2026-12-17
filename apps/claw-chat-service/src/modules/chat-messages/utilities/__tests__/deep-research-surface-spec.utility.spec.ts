import { describe, expect, it } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { DeepResearchSurfaceKind } from '../../enums/deep-research-surface-kind.enum';
import { readSurfaceMarker, readSurfacePlan } from '../deep-research-surface-metadata.utility';
import {
  requestAsksDeepResearch,
  requestPicks,
  surfaceSpec,
  surfaceThreadTitle,
} from '../deep-research-surface-spec.utility';

const DEEP = ResearchMode.DEEP_RESEARCH;

describe('requestAsksDeepResearch', () => {
  it('sees the top level, an escalation step and a pipeline stage', () => {
    expect(requestAsksDeepResearch({ researchMode: DEEP })).toBe(true);
    expect(
      requestAsksDeepResearch({ chain: [{ researchMode: 'NONE' }, { researchMode: DEEP }] }),
    ).toBe(true);
    expect(requestAsksDeepResearch({ customStages: [{ researchMode: DEEP }] })).toBe(true);
  });

  it('does not see any other mode', () => {
    expect(requestAsksDeepResearch({ researchMode: ResearchMode.SEARCH })).toBe(false);
    expect(requestAsksDeepResearch({ chain: [{ researchMode: ResearchMode.SEARCH }] })).toBe(false);
    expect(requestAsksDeepResearch({})).toBe(false);
  });
});

describe('requestPicks', () => {
  it('lists the named models and nothing it has to guess', () => {
    expect(
      requestPicks({
        models: [{ provider: 'A', model: 'a1' }],
        chain: [{ provider: 'B', model: 'b1' }, { provider: 'C' }],
        requestedProvider: 'D',
        requestedModel: 'd1',
      }),
    ).toEqual([
      { provider: 'A', model: 'a1' },
      { provider: 'B', model: 'b1' },
      { provider: 'D', model: 'd1' },
    ]);
    expect(requestPicks({ requestedProvider: 'D' })).toEqual([]);
  });
});

describe('surface specs', () => {
  it('has a spec and a title for every kind', () => {
    for (const kind of Object.values(DeepResearchSurfaceKind)) {
      expect(surfaceSpec(kind).schema).toBeDefined();
      expect(surfaceThreadTitle(kind, { pack: 'x' }, 'A question').length).toBeGreaterThan(0);
    }
  });
});

describe('surface metadata', () => {
  it('reads the marker of a run and refuses anything else', () => {
    const marker = { kind: DeepResearchSurfaceKind.PIPELINE, cardId: 'c1' };
    expect(readSurfaceMarker({ deepResearchSurface: marker })).toEqual(marker);
    expect(readSurfaceMarker({ deepResearchSurface: { kind: 'nope', cardId: 'c1' } })).toBeNull();
    expect(readSurfaceMarker(null)).toBeNull();
    expect(readSurfaceMarker({})).toBeNull();
  });

  it('reads the plan of a card and refuses a card of normal chat', () => {
    const plan = {
      kind: DeepResearchSurfaceKind.COMPARE,
      threadId: 't1',
      userMessageId: 'u1',
      request: { a: 1 },
    };
    expect(readSurfacePlan({ jobId: 'j', state: 'RUNNING', surface: plan })).toEqual(plan);
    expect(readSurfacePlan({ jobId: 'j', state: 'RUNNING' })).toBeNull();
    expect(readSurfacePlan({ surface: { ...plan, request: null } })).toBeNull();
  });
});
