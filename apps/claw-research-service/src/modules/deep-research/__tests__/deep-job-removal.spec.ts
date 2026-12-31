import type { DeepJobPlanState } from '../types/deep-research.types';
import { lineFactsOf } from '../utilities/deep-job-money.utility';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import { moneyStateOf, REMOVED_JOB_TEXTS } from '../utilities/deep-job-removal.utility';

const state: DeepJobPlanState = {
  ...emptyPlanState(),
  pending: ['secret one', 'secret two'],
  inflight: ['secret three'],
  used: ['secret four'],
  providersUsed: ['secret-provider'],
  searchUnits: { answered: 2, failed: 9 },
  optionWork: {
    MORE_LANGUAGES: {
      units: [{ queries: [{ query: 'secret five', language: 'fr' }], answered: 1, failed: 2 }],
      started: 3,
      done: 1,
      failed: 1,
      ended: false,
      languages: ['fr'],
    },
  },
};

const row = (planState: unknown, stopReason = 'PROVIDERS_UNAVAILABLE') => ({
  costMicroUsd: 500n,
  maxQueries: 20,
  planState: planState as never,
  stopReason,
});

describe('what a removed Deep research job keeps to be priced', () => {
  it('gives the same line facts before and after, so a delete cannot change the charge', () => {
    expect(lineFactsOf(row(moneyStateOf(state)), [])).toEqual(lineFactsOf(row(state), []));
    expect(lineFactsOf(row(moneyStateOf(state)), [])[0]).toMatchObject({
      countedUnits: 14,
      doneUnits: 2,
    });
  });

  it('keeps counts and no word of the job', () => {
    expect(JSON.stringify(moneyStateOf(state))).not.toMatch(/secret|"fr"/);
  });

  it('is stable: removing a removed job changes nothing', () => {
    expect(moneyStateOf(moneyStateOf(state))).toEqual(moneyStateOf(state));
  });

  it('reads an unreadable or empty state as no work', () => {
    expect(moneyStateOf(null)).toEqual(emptyPlanState());
    expect(moneyStateOf({})).toEqual(emptyPlanState());
  });

  it('never wipes the plan state with the texts', () => {
    expect(REMOVED_JOB_TEXTS).not.toHaveProperty('planState');
  });
});
