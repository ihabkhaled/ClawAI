import { describe, expect, it } from 'vitest';

import { initialCoverageMet } from '../utilities/deep-initial-coverage.utility';
import { languageOutcomesOf } from '../utilities/deep-language-outcomes.utility';
import { queryKeyOf } from '../utilities/deep-job-query-planner.utility';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { stopReasonBeforeSlice } from '../utilities/deep-job-limits.utility';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type { DeepJobSettings } from '../types/deep-research.types';

const meta = (language: string | null) => ({ language, country: null, sourceType: null });
const state = {
  inflight: [],
  pending: ['inflation in Egypt', 'التضخم في مصر'],
  meta: {
    [queryKeyOf('inflation in Egypt')]: meta(null),
    [queryKeyOf('التضخم في مصر')]: meta('ar'),
  },
  languages: {},
};

describe('initialCoverageMet', () => {
  it('is false while a planned language has a search queued and none sent', () => {
    expect(initialCoverageMet(state)).toBe(false);
    expect(initialCoverageMet({ ...state, pending: [], inflight: ['التضخم في مصر'] })).toBe(false);
  });

  it('is true once that language was sent, answered or not', () => {
    const languages = { ar: { sent: 1, answered: 0, found: 0 } };
    expect(initialCoverageMet({ ...state, languages })).toBe(true);
  });

  it('is true when only searches with no language are left, or none', () => {
    expect(initialCoverageMet({ ...state, pending: ['inflation in Egypt'] })).toBe(true);
    expect(initialCoverageMet({ ...state, pending: [] })).toBe(true);
  });
});

describe('languageOutcomesOf with the report language', () => {
  it('never calls the report language not searched', () => {
    expect(languageOutcomesOf(['en', 'ar'], {}, 'en')).toEqual([
      { language: 'ar', outcome: 'NOT_SEARCHED' },
    ]);
  });
});

describe('saturation waits for the first pass of every language', () => {
  const bounds = { maxQueries: 100, maxPages: 100, maxMinutes: 60, maxCostMicroUsd: null } as never;
  const settings = { enabled: true, adminPreview: false } as unknown as DeepJobSettings;
  const jobWith = (languages: Record<string, unknown>): ResearchJob =>
    ({
      cancelRequested: false,
      startedByAdmin: false,
      resumeCount: 0,
      consecutiveFailures: 0,
      activeMs: 0,
      costMicroUsd: 0n,
      queriesUsed: 0,
      pagesUsed: 0,
      expiresAt: new Date(Date.now() + 3_600_000),
      planState: { ...emptyPlanState(), ...state, dryQueries: 500, languages },
    }) as unknown as ResearchJob;

  it('goes on while a language was never asked, then ends as saturated', () => {
    expect(stopReasonBeforeSlice(jobWith({}), settings, Date.now(), bounds)).toBeNull();
    const asked = jobWith({ ar: { sent: 2, answered: 2, found: 0 } });
    expect(stopReasonBeforeSlice(asked, settings, Date.now(), bounds)).toBe(
      DeepJobStopReason.SATURATED,
    );
  });
});
