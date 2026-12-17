import { describe, expect, it } from 'vitest';

import { DeepResearchSurfaceKind } from '../../enums/deep-research-surface-kind.enum';
import type { DeepResearchSurfaceScope } from '../../types/deep-research-surface.types';
import {
  currentDeepResearchScope,
  runWithDeepResearchSources,
  takeUserMessageSlot,
} from '../deep-research-surface-scope.utility';

const scope = (): DeepResearchSurfaceScope => ({
  sources: { jobId: 'job-1', result: { evidence: 'E' } as never },
  marker: { kind: DeepResearchSurfaceKind.COMPARE, cardId: 'card-1' },
  adoptUserMessageId: 'user-1',
  rerun: false,
  consumed: false,
});

describe('the Deep research surface scope', () => {
  it('is absent for an ordinary request', () => {
    expect(currentDeepResearchScope()).toBeUndefined();
    expect(takeUserMessageSlot()).toBeUndefined();
  });

  it('reaches everything the run starts, and ends with it', async () => {
    const inside = await runWithDeepResearchSources(scope(), async () => {
      await Promise.resolve();
      return currentDeepResearchScope()?.sources.jobId;
    });

    expect(inside).toBe('job-1');
    expect(currentDeepResearchScope()).toBeUndefined();
  });

  it('hands the user-message slot out exactly once', () => {
    runWithDeepResearchSources(scope(), () => {
      expect(takeUserMessageSlot()?.adoptUserMessageId).toBe('user-1');
      expect(takeUserMessageSlot()).toBeUndefined();
    });
  });

  it('keeps two runs apart', async () => {
    const other = { ...scope(), sources: { jobId: 'job-2', result: { evidence: 'F' } as never } };
    const seen = await Promise.all([
      runWithDeepResearchSources(scope(), async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return currentDeepResearchScope()?.sources.jobId;
      }),
      runWithDeepResearchSources(other, async () => currentDeepResearchScope()?.sources.jobId),
    ]);

    expect(seen).toEqual(['job-1', 'job-2']);
  });
});
