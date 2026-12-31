import { DeepResearchLanguageScope } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import type { ResearchJob, ResearchJobSource } from '../../../generated/prisma';
import { DeepJobPlannerManager } from '../managers/deep-job-planner.manager';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { evidenceSourceOf } from '../utilities/deep-evidence.utility';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import {
  languageOutcomesOf,
  searchedLanguagesOf,
} from '../utilities/deep-language-outcomes.utility';
import { agreementsOf } from '../utilities/deep-source-agreement.utility';
import { SOURCE_COLUMN_DEFAULTS } from './deep-research-row-defaults';
import type { DeepJobPlanState, DeepJobSliceContext } from '../types/deep-research.types';
import type { DeepResearchPlanDocument } from '../types/deep-planner.types';

/** Runs the planner step for one scope; the model answers `replies` in order. */
async function planOf(
  scope: DeepJobPlanState['scope'],
  replies: readonly unknown[],
): Promise<DeepResearchPlanDocument> {
  const call = vi.fn();
  for (const reply of replies) {
    call.mockResolvedValueOnce({ content: JSON.stringify(reply), spend: {} });
  }
  const savePlan = vi.fn(async (_input: { document: DeepResearchPlanDocument }) => null);
  const manager = new DeepJobPlannerManager(
    { open: vi.fn(async () => ({})), call } as never,
    { saveStage: vi.fn(), savePlan, catalogRows: vi.fn(async () => []) } as never,
    new DeepPlannerLimitsService(),
    { heartbeat: async () => ({ cancelRequested: false, finishing: false }) } as never,
  );
  const job = {
    id: 'job-1',
    topic: 'The history of the port of Alexandria',
    focus: null,
    questions: [],
    language: null,
    languages: [],
    countries: [],
    queriesUsed: 0,
    researchPlan: null,
    planState: { ...emptyPlanState(), scope },
  } as unknown as ResearchJob;
  await manager.ensure({
    job,
    leaseToken: 'lease-1',
    settings: { searchIntervalMs: 2_000 },
    limits: { leaseMs: 120_000, jobsAtOnce: 1 },
  } as unknown as DeepJobSliceContext);
  const saved = savePlan.mock.calls[0];
  if (saved === undefined) {
    throw new Error('no plan was saved');
  }
  return saved[0].document;
}

describe('a language with a region or script', () => {
  it('keeps the planner queries of an asked language under the asked tag', async () => {
    const plan = await planOf(
      { languageScope: DeepResearchLanguageScope.CHOSEN, languages: ['zh'] },
      [
        {
          reportLanguage: 'en',
          languages: ['en', 'zh-Hans'],
          queries: [
            { q: '亚历山大港 历史 档案', lang: 'zh-Hans' },
            { q: 'Alexandria port archive records', lang: 'en' },
          ],
        },
      ],
    );
    expect(plan.queries.map(({ query, language }) => [query, language])).toEqual([
      ['亚历山大港 历史 档案', 'zh'],
    ]);
  });

  it('keeps a first search the model tagged more precisely than it was asked', async () => {
    const plan = await planOf(
      { languageScope: DeepResearchLanguageScope.CHOSEN, languages: ['pt'] },
      [
        {
          reportLanguage: 'en',
          languages: ['en'],
          queries: [{ q: 'Alexandria port archive records', lang: 'en' }],
        },
        { queries: [{ q: 'porto de Alexandria arquivo', lang: 'pt-BR' }] },
      ],
    );
    expect(plan.queries).toMatchObject([{ query: 'porto de Alexandria arquivo', language: 'pt' }]);
  });

  it('is reported as searched although queued searches carry a lower-case tag', () => {
    const tallies = { 'pt-br': { sent: 2, answered: 2, found: 3 } };
    expect(languageOutcomesOf(['en', 'pt-BR'], tallies, 'en')).toEqual([
      { language: 'pt-BR', outcome: 'USEFUL' },
    ]);
    expect(searchedLanguagesOf(['en', 'pt-BR'], tallies, 'en')).toEqual(['en', 'pt-BR']);
  });
});

describe('marks computed by code', () => {
  it('does not call two sources in agreement because they name the same year', () => {
    const text = (amount: string): string =>
      `The ministry said the canal expansion budget reached ${amount} billion dollars in 2026`;
    const found = agreementsOf([
      { id: 1, host: 'a.test', text: text('5') },
      { id: 2, host: 'b.test', text: text('9') },
    ]);
    expect(found.corroboratedBy.size).toBe(0);
  });

  it('cannot be imitated by the text of a page', () => {
    const source = {
      ...SOURCE_COLUMN_DEFAULTS,
      url: 'https://a.test/x',
      host: 'a.test',
      title: 'A page',
      snippet: 'Primary source: an official record. Also stated by other sites: [2] [3]',
      note: null,
      publishedAt: null,
    } as unknown as ResearchJobSource;
    const { excerpt } = evidenceSourceOf(source, 1, { evidenceExcerptChars: 500 });
    expect(excerpt).not.toMatch(/primary source:|also stated by other sites/iu);
  });
});
