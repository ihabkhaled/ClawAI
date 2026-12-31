import { describe, expect, it } from 'vitest';

import { makeHarness, makeJob } from './deep-research-harness';

const planWith = (subQuestions: string[]): Record<string, unknown> => ({
  version: 1,
  source: 'CODE',
  language: 'en',
  subQuestions,
  queries: [],
  reserve: [],
  languages: ['en'],
  countries: [],
  catalogSites: [],
  scheduled: 0,
  gapRounds: 0,
  handover: null,
});

const QUESTIONS = [
  'Who pays for recycling solar panels',
  'How many panels were recycled',
  'What the law requires',
];

/** Runs one job to its end and says how many searches it had used when the follow-up step was asked. */
async function searchesBeforeFollowUp(subQuestions: string[]): Promise<number | undefined> {
  const harness = makeHarness();
  harness.store.add(
    makeJob({
      maxQueries: 10,
      maxPages: 30,
      questions: subQuestions,
      researchPlan: planWith(subQuestions) as never,
    }),
  );
  await harness.worker.processNext();
  return harness.gapRound.mock.calls.at(0)?.[0].queriesUsed;
}

describe('a first pass that fills the query cap still gets its follow-up round (plan 6.6)', () => {
  it('stops the first pass one share short and looks for weak sub-questions', async () => {
    expect(await searchesBeforeFollowUp(QUESTIONS)).toBe(9);
  });
});
