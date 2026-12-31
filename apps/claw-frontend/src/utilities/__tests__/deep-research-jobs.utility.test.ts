import { describe, expect, it } from 'vitest';

import {
  DEEP_RESEARCH_PAUSED_POLL_MS,
  DEEP_RESEARCH_POLL_MS,
} from '@/constants/deep-research.constants';
import { DeepResearchJobSourceType } from '@/enums/deep-research-jobs.enum';
import { DeepResearchJobStatus } from '@/enums/deep-research.enum';
import type { DeepResearchJobSourceView } from '@/types/deep-research-jobs.types';
import type { DeepResearchJob } from '@/types/deep-research.types';
import {
  clampDeepSearch,
  deepListQueryFrom,
  deepListRequestParams,
  deepSourcesListed,
  deepSourcesNotOpened,
  groupDeepSources,
  hasDeepListFilters,
  deepJobsPollDelayMs,
  deepJobEmptyReportKey,
} from '@/utilities/deep-research-jobs.utility';

const reader = (values: Record<string, string>) => (name: string) => values[name] ?? '';
const job = (status: DeepResearchJobStatus, createdAt: string) =>
  ({ status, createdAt, activeSeconds: 0 }) as unknown as DeepResearchJob;
const source = (over: Partial<DeepResearchJobSourceView>) =>
  ({
    sourceType: DeepResearchJobSourceType.NEWS,
    language: 'en',
    read: true,
    failureCode: null,
    ...over,
  }) as DeepResearchJobSourceView;

describe('deep research list utilities', () => {
  it('falls back to page 1, 25 rows and newest first for bad URL values', () => {
    const query = deepListQueryFrom(reader({ page: '-3', limit: '20', sort: 'DROP', order: 'x' }));
    expect(query).toMatchObject({ page: 1, limit: 25, sort: '', order: 'desc' });
  });

  it('keeps the four allowed sizes', () => {
    for (const limit of [10, 25, 50, 100]) {
      expect(deepListQueryFrom(reader({ limit: String(limit) })).limit).toBe(limit);
    }
  });

  it('caps the search text and sends only what is set', () => {
    expect(clampDeepSearch(`  ${'a'.repeat(500)}`)).toHaveLength(200);
    const query = deepListQueryFrom(reader({ q: 'solar', from: '2026-12-01', to: '2026-12-02' }));
    expect(deepListRequestParams(query)).toEqual({
      page: '1',
      limit: '25',
      order: 'desc',
      q: 'solar',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T23:59:59.999Z',
    });
    expect(hasDeepListFilters(query)).toBe(true);
    expect(hasDeepListFilters(deepListQueryFrom(reader({ q: 'solar' })))).toBe(false);
  });

  it('polls only while a recent job is live, as often as the busiest row needs', () => {
    const now = Date.parse('2026-12-17T12:00:00Z');
    const running = job(DeepResearchJobStatus.RUNNING, '2026-12-17T11:00:00Z');
    const paused = job(DeepResearchJobStatus.PAUSED_BUDGET, '2026-12-17T11:00:00Z');
    expect(deepJobsPollDelayMs([running, paused], now)).toBe(DEEP_RESEARCH_POLL_MS);
    expect(deepJobsPollDelayMs([paused], now)).toBe(DEEP_RESEARCH_PAUSED_POLL_MS);
    expect(
      deepJobsPollDelayMs([job(DeepResearchJobStatus.RUNNING, '2026-12-10T11:00:00Z')], now),
    ).toBe(false);
    expect(
      deepJobsPollDelayMs([job(DeepResearchJobStatus.COMPLETED, '2026-12-17T11:00:00Z')], now),
    ).toBe(false);
  });

  it('groups sources by type then language', () => {
    const groups = groupDeepSources([source({}), source({ language: 'ar' })]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.languages.map((entry) => entry.language)).toEqual(['en', 'ar']);
  });

  // Owner 2026-12-30: 326 links nobody tried were shown as pages that "could not be opened".
  it('lists as not opened only the pages that were tried and failed', () => {
    const untried = source({ read: false });
    const failed = source({ read: false, failureCode: 'TIMEOUT' });
    const list = [source({}), untried, failed];

    expect(deepSourcesNotOpened(list)).toEqual([failed]);
    expect(deepSourcesListed(list)).toEqual([list[0], untried]);
  });
});

describe('deepJobEmptyReportKey', () => {
  it('says "no report was written" only for a finished job', () => {
    expect(deepJobEmptyReportKey(DeepResearchJobStatus.QUEUED)).toBe(
      'deepResearchJobs.status.queued',
    );
    expect(deepJobEmptyReportKey(DeepResearchJobStatus.RUNNING)).toBe(
      'deepResearchJobs.status.running',
    );
    expect(deepJobEmptyReportKey(DeepResearchJobStatus.WRITING)).toBe(
      'deepResearchJobs.detail.writing',
    );
    expect(deepJobEmptyReportKey(DeepResearchJobStatus.FAILED)).toBe(
      'deepResearchJobs.detail.noReport',
    );
  });
});
