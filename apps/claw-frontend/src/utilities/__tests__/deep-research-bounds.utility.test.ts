import { describe, expect, it } from 'vitest';

import {
  DEEP_RESEARCH_PLAN_BOUNDS,
  DEEP_RESEARCH_SETTING_BOUNDS,
} from '@/constants/deep-research.constants';
import { DeepResearchPlanField, DeepResearchSettingField } from '@/enums/deep-research.enum';
import { isOutOfRange, outOfRangeMessage } from '@/utilities/deep-research-bounds.utility';
import { planRequestOf } from '@/utilities/deep-research.utility';

const QUERIES = DEEP_RESEARCH_SETTING_BOUNDS[DeepResearchSettingField.MAX_QUERIES_PER_JOB];

describe('deep research bounds', () => {
  it('flags a value above the limit and names the limits', () => {
    const t = (key: string, values?: Record<string, string | number>): string =>
      `${key} ${String(values?.['min'])}-${String(values?.['max'])}`;
    expect(outOfRangeMessage('9999', QUERIES, t)).toBe('deepResearch.admin.outOfRange 5-1000');
    expect(outOfRangeMessage('1000', QUERIES, t)).toBeUndefined();
  });

  it('leaves a blank box alone and refuses decimals', () => {
    expect(isOutOfRange('', QUERIES)).toBe(false);
    expect(isOutOfRange('6.5', QUERIES)).toBe(true);
  });

  it('never sends a plan row outside the bounds', () => {
    const max = DEEP_RESEARCH_PLAN_BOUNDS[DeepResearchPlanField.MAX_PAGES][1];
    const draft = { maxQueries: '6', maxPages: String(max + 1), maxMinutes: '5', maxCostUsd: '' };
    expect(planRequestOf(draft)).toBeNull();
    expect(planRequestOf({ ...draft, maxPages: String(max) })).not.toBeNull();
  });

  it('names the one allowed number instead of a range from it to itself', () => {
    const t = (key: string, values?: Record<string, string | number>): string =>
      `${key} ${String(values?.['min'])}-${String(values?.['max'])}`;
    expect(outOfRangeMessage('3', [5, 5], t)).toBe('deepResearch.admin.onlyValue 5-5');
    expect(outOfRangeMessage('5', [5, 5], t)).toBeUndefined();
  });
});
