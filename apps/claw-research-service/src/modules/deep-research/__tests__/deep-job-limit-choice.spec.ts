import { describe, expect, it, vi } from 'vitest';

import { startDeepJobSchema } from '../dto/deep-job.dto';
import {
  addedCostOf,
  atLimitColumnsOf,
  atLimitFieldOf,
  newOptionCapsOf,
  secondLimitAddOf,
} from '../utilities/deep-job-pause.utility';
import { pageStartRequestOf } from '../utilities/deep-job-start-request.utility';
import { limitJob } from './deep-job-pause-harness';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const START = { topic: 'solar panel recycling', budgetMicroUsd: 1_000 };
const GO_ON = { budgetChoice: 'CONTINUE_TO_SECOND_LIMIT', secondLimitMicroUsd: 1_600 };
const admitted = (pricePolicyVersion: number | null) => ({ pricePolicyVersion }) as never;

describe('what a person chooses for the moment their limit is used up', () => {
  it.each([
    [{}, true],
    [{ budgetChoice: 'ASK' }, true],
    [{ budgetChoice: 'FINISH' }, true],
    [GO_ON, true],
    [{ budgetChoice: 'CONTINUE_TO_SECOND_LIMIT' }, false],
    [{ secondLimitMicroUsd: 1_600 }, false],
    [{ budgetChoice: 'ASK', secondLimitMicroUsd: 1_600 }, false],
    [{ ...GO_ON, secondLimitMicroUsd: 1_000 }, false],
    [{ ...GO_ON, budgetMicroUsd: undefined }, false],
    [{ budgetChoice: 'SPEND_IT_ALL' }, false],
  ])('%j is accepted: %s', (over, ok) => {
    expect(startDeepJobSchema.safeParse({ ...START, ...over }).success).toBe(ok);
  });

  it('is kept only on a job that has an accepted limit; silence means ask', () => {
    const request = pageStartRequestOf('u', startDeepJobSchema.parse({ ...START, ...GO_ON }));
    expect(atLimitFieldOf(request, admitted(2))).toEqual({
      atLimit: { choice: 'CONTINUE_TO_SECOND_LIMIT', secondLimitMicroUsd: 1_600 },
    });
    expect(atLimitFieldOf(request, admitted(1))).toEqual({});
    expect(atLimitFieldOf(request, admitted(null))).toEqual({});
    const silent = pageStartRequestOf('u', startDeepJobSchema.parse(START));
    expect(atLimitFieldOf(silent, admitted(2))).toEqual({
      atLimit: { choice: 'ASK', secondLimitMicroUsd: null },
    });
    expect(atLimitColumnsOf(undefined)).toEqual({});
  });

  it('adds only what the second limit adds, and nothing when it is already passed', () => {
    const job = limitJob({ budgetChoice: 'CONTINUE_TO_SECOND_LIMIT', secondLimitMicroUsd: 1_600n });
    expect(secondLimitAddOf(job)).toBe(600);
    expect(secondLimitAddOf({ ...job, budgetChoice: 'ASK' })).toBeNull();
    expect(secondLimitAddOf({ ...job, priceMicroUsd: 1_600n })).toBeNull();
    expect(addedCostOf(job, 601)).toBe(301);
  });

  it('keeps the units an option promised beside its new cap', () => {
    const stored = [{ key: 'EXTRA_LANGUAGES', maxCostMicroUsd: 1, plannedUnits: 3 }];
    const caps = [{ key: 'EXTRA_LANGUAGES', maxCostMicroUsd: 2 }] as never;
    expect(newOptionCapsOf(stored, caps)).toEqual([{ ...stored[0], maxCostMicroUsd: 2 }]);
    expect(newOptionCapsOf(null, caps)).toEqual(caps);
  });
});
