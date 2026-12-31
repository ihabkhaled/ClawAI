/**
 * The options of a job that are searches: each pays from its own price line, stops at its own cap and is counted in the
 * units it sold. The slices, the search and the ledger service are real; the search provider, the model and the charge
 * rows are stand-ins (the rows' own rules are in deep-job-ledger.postgres.spec.ts). Every price is made up.
 */
import { DeepResearchPriceLineKey as Key } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { paidRequestGate } from '../../../common/utilities/paid-request-scope.utility';
import type { ResearchJob } from '../../../generated/prisma';
import { DeepResearchModule } from '../deep-research.module';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobOptionsManager } from '../managers/deep-job-options.manager';
import { DEFAULT_DEEP_PLANNER_LIMITS } from '../utilities/deep-planner-limits.utility';
import { emptyPlanState, planStateOf } from '../utilities/deep-job-plan-state.utility';
import { lineFactsOf, optionCapsOf } from '../utilities/deep-job-money.utility';
import { evidenceOf } from '../utilities/deep-evidence.utility';
import {
  afterUnitSearch,
  languageQueriesOf,
  optionWorkOf,
  ownWorkBoundsOf,
} from '../utilities/deep-option-work.utility';
import { type DeepHarness, makeHarness, makeJob, searchAnswer } from './deep-research-harness';

const PRICE = 100;
const MODEL_COST = 30;
const LANGUAGES = { key: Key.EXTRA_LANGUAGES, maxCostMicroUsd: 2_000, plannedUnits: 2 };
const EXHAUSTIVE = { key: Key.EXHAUSTIVE_SEARCH, maxCostMicroUsd: 3_000, plannedUnits: 2 };

type Row = { line: string; status: string; max: number; cost: number };

/** The charge rows with the cap rules of the real repository, in memory. */
function chargeRows(jobOf: () => ResearchJob, patch: (over: Partial<ResearchJob>) => void) {
  const rows = new Map<string, Row>();
  const used = (line: (key: string) => boolean): number =>
    [...rows.values()]
      .filter((row) => line(row.line) && row.status !== 'RELEASED')
      .reduce((sum, row) => sum + (row.status === 'SETTLED' ? row.cost : row.max), 0);
  const end = (id: string, status: string, cost: number): boolean => {
    const row = rows.get(id);
    if (row?.status !== 'HELD') return false;
    rows.set(id, { ...row, status, cost });
    if (status !== 'UNKNOWN') patch({ heldMicroUsd: jobOf().heldMicroUsd - BigInt(row.max) });
    if (status === 'SETTLED') patch({ costMicroUsd: jobOf().costMicroUsd + BigInt(cost) });
    return true;
  };
  const repository = {
    hold: async (input: { operationId: string; lineKey: string; maxMicroUsd: number }) => {
      if (rows.has(input.operationId)) return DeepJobHoldResult.REPEAT;
      const caps = optionCapsOf(jobOf().optionCaps);
      const total = [...caps.values()].reduce((sum, cap) => sum + Number(cap), 0);
      const cap =
        input.lineKey === Key.BASE
          ? Number(jobOf().maxCostMicroUsd) - total
          : Number(caps.get(input.lineKey) ?? -1n);
      if (used((line) => line === input.lineKey) + input.maxMicroUsd > cap) {
        return DeepJobHoldResult.NO_ROOM;
      }
      rows.set(input.operationId, {
        line: input.lineKey,
        status: 'HELD',
        max: input.maxMicroUsd,
        cost: 0,
      });
      patch({ heldMicroUsd: jobOf().heldMicroUsd + BigInt(input.maxMicroUsd) });
      return DeepJobHoldResult.HELD;
    },
    settle: async (_job: string, id: string, cost: number) => end(id, 'SETTLED', cost),
    release: async (_job: string, id: string) => end(id, 'RELEASED', 0),
    unknown: async (_job: string, id: string) => end(id, 'UNKNOWN', 0),
    optionUsageOf: vi.fn(
      async () =>
        new Map(
          [Key.EXTRA_LANGUAGES, Key.EXHAUSTIVE_SEARCH]
            .filter((key) => [...rows.values()].some((row) => row.line === key))
            .map((key) => [key as string, BigInt(used((line) => line === key))]),
        ),
    ),
  };
  const totals = () =>
    [Key.EXTRA_LANGUAGES, Key.EXHAUSTIVE_SEARCH]
      .map((key) => {
        const own = [...rows.values()].filter((row) => row.line === key);
        const done = own.filter((row) => row.status === 'SETTLED');
        return {
          key,
          costMicroUsd: done.reduce((sum, row) => sum + row.cost, 0),
          tried: own.length,
          done: done.length,
        };
      })
      .filter((entry) => entry.tried > 0);
  return { rows, used, repository, totals };
}

const modelReply = (tags: string[], each = 2): string =>
  JSON.stringify({
    queries: tags.flatMap((lang) =>
      Array.from({ length: each }, (_unused, index) => ({
        q: `${lang} words ${String(index)}`,
        lang,
      })),
    ),
  });

function build(
  over: Partial<ResearchJob>,
  setup: { reply?: string | null; fails?: (query: string) => boolean } = {},
) {
  const { reply = modelReply(['ja', 'pt']), fails = () => false } = setup;
  const charges = chargeRows(
    () => harness.store.job(),
    (patch) => {
      harness.store.jobs.set('job-1', { ...harness.store.job(), ...patch });
    },
  );
  const models = {
    open: vi.fn(async () => (reply === null ? null : {})),
    call: vi.fn(async (_job: unknown, _session: unknown, input: { lineKey: string }) => {
      const id = 'model';
      const held = { operationId: id, lineKey: input.lineKey, maxMicroUsd: MODEL_COST };
      if ((await charges.repository.hold(held)) !== DeepJobHoldResult.HELD) return null;
      await charges.repository.settle('job-1', id, MODEL_COST);
      return { content: reply };
    }),
  };
  const harness: DeepHarness = makeHarness({ money: { charges: charges.repository, models } });
  harness.state.engines = [{ ...harness.state.engines[0], costMicroUsdPerCall: PRICE }];
  const asked: Array<{ query: string; language: unknown }> = [];
  harness.executeExpansion.mockImplementation(
    async (_user: string, dto: { query: string; filters: Record<string, unknown> }) => {
      const ticket = await paidRequestGate()?.open();
      ticket?.sent();
      asked.push({ query: dto.query, language: dto.filters['language'] });
      if (fails(dto.query)) throw new Error('vendor is down');
      return searchAnswer(dto.query, asked.length);
    },
  );
  harness.store.add(
    makeJob({
      pricePolicyVersion: 2,
      maxQueries: 8,
      maxPages: 400,
      maxCostMicroUsd: 20_000n,
      languages: ['en'],
      ...over,
    }),
  );
  const facts = () => {
    const [base, ...options] = lineFactsOf(harness.store.job(), charges.totals());
    return { base, options };
  };
  const run = async () => {
    // A failing provider gives the job back for a while: claim it again until it ended.
    for (let turn = 0; turn < 40 && harness.store.finals.length === 0; turn += 1) {
      harness.store.jobs.set('job-1', { ...harness.store.job(), nextRunAt: new Date(0) });
      await harness.worker.processNext();
    }
  };
  return { harness, charges, models, asked, facts, run };
}

describe('extra languages', () => {
  it('searches what was sold in new languages, first, on its own line and in whole units', async () => {
    const t = build({ optionCaps: [LANGUAGES] as never });

    await t.run();

    expect(t.asked.slice(0, 4)).toEqual([
      { query: 'ja words 0', language: 'ja' },
      { query: 'ja words 1', language: 'ja' },
      { query: 'pt words 0', language: 'pt' },
      { query: 'pt words 1', language: 'pt' },
    ]);
    expect(t.models.call).toHaveBeenCalledTimes(1);
    expect(t.charges.used((line) => line === Key.EXTRA_LANGUAGES)).toBe(4 * PRICE + MODEL_COST);
    expect(t.facts().options).toEqual([
      {
        key: Key.EXTRA_LANGUAGES,
        usedCostMicroUsd: 4 * PRICE + MODEL_COST,
        ran: true,
        countedUnits: 2,
        doneUnits: 2,
      },
    ]);
    // The job still sent every search of its own, and its line counts only those.
    expect(t.harness.store.job().queriesUsed).toBe(8);
    expect(t.facts().base).toMatchObject({ countedUnits: 8, doneUnits: 8 });
    expect(t.facts().base?.usedCostMicroUsd).toBe(8 * PRICE);
  });

  it('counts a language where every search failed as not done, and the job goes on', async () => {
    const t = build(
      { optionCaps: [LANGUAGES] as never },
      { fails: (query) => query.startsWith('pt') },
    );

    await t.run();

    expect(t.facts().options[0]).toMatchObject({ ran: true, countedUnits: 2, doneUnits: 1 });
    expect(t.harness.store.job().queriesUsed).toBe(8);
    expect(t.harness.store.job().stopReason).not.toBe(DeepJobStopReason.PROVIDERS_UNAVAILABLE);
  });

  it('never ends the job because all of its own searches failed, and says nothing was done', async () => {
    const reply = modelReply(['ja', 'pt'], 4);
    const t = build(
      { optionCaps: [LANGUAGES] as never },
      { reply, fails: (query) => query.includes(' words ') },
    );

    await t.run();

    expect(t.facts().options[0]).toMatchObject({ countedUnits: 2, doneUnits: 0 });
    expect(t.facts().base).toMatchObject({ countedUnits: 8, doneUnits: 8 });
  });

  it('runs nothing and uses nothing without a model to write the searches', async () => {
    const t = build({ optionCaps: [LANGUAGES] as never }, { reply: null });

    await t.run();

    expect(t.models.open).toHaveBeenCalledTimes(1);
    expect(t.facts().options).toEqual([
      { key: Key.EXTRA_LANGUAGES, usedCostMicroUsd: 0, ran: false, countedUnits: 0, doneUnits: 0 },
    ]);
    expect(t.harness.store.job().queriesUsed).toBe(8);
  });

  it('tells a paid model call that led to no search as one unit that failed', async () => {
    const t = build({ optionCaps: [LANGUAGES] as never }, { reply: 'not json' });

    await t.run();

    expect(t.facts().options[0]).toMatchObject({
      usedCostMicroUsd: MODEL_COST,
      ran: true,
      countedUnits: 1,
      doneUnits: 0,
    });
  });

  it('stops at its own cap: the language cut by it leaves the count, the job is untouched', async () => {
    const small = { ...LANGUAGES, maxCostMicroUsd: MODEL_COST + 2 * PRICE };
    const t = build({ optionCaps: [small] as never });

    await t.run();

    expect(t.charges.used((line) => line === Key.EXTRA_LANGUAGES)).toBe(small.maxCostMicroUsd);
    expect(t.facts().options[0]).toMatchObject({ countedUnits: 1, doneUnits: 1 });
    expect(t.harness.store.job().queriesUsed).toBe(8);
  });

  it('does not ask or pay again after a worker died in the middle of it', async () => {
    const t = build({ optionCaps: [LANGUAGES] as never });
    t.harness.store.failNextResultCheckpoint = true;

    await t.run();

    expect(t.models.call).toHaveBeenCalledTimes(1);
    expect(t.charges.used((line) => line === Key.EXTRA_LANGUAGES)).toBe(4 * PRICE + MODEL_COST);
  });

  it('is told to the report as searched languages', async () => {
    const t = build({ optionCaps: [LANGUAGES] as never });
    await t.run();

    const evidence = evidenceOf(t.harness.store.job(), [], null, DEFAULT_DEEP_PLANNER_LIMITS);

    expect(evidence.coverage.languages).toEqual(['en', 'ja', 'pt']);
  });
});

it('tells the report writer that a second review was bought', () => {
  const of = (optionCaps: unknown) =>
    evidenceOf(makeJob({ optionCaps: optionCaps as never }), [], null, DEFAULT_DEEP_PLANNER_LIMITS)
      .secondReview;

  expect(of([{ key: Key.SECOND_REVIEW, maxCostMicroUsd: 100, plannedUnits: 1 }])).toBe(true);
  expect(of([LANGUAGES])).toBeUndefined();
  expect(of(null)).toBeUndefined();
});

describe('exhaustive search', () => {
  it('starts when the job finished its own searches and sends only new ones', async () => {
    const t = build({
      questions: [
        'who pays for collection',
        'which rules apply abroad',
        'how much glass is reused',
      ],
      optionCaps: [EXHAUSTIVE] as never,
    });
    t.harness.tuning['research.deepOptions.queriesPerRound'] = 4;

    await t.run();

    const queries = t.asked.map(({ query }) => query.toLowerCase());
    expect(new Set(queries).size).toBe(queries.length);
    expect(t.charges.used((line) => line === Key.EXHAUSTIVE_SEARCH)).toBe(8 * PRICE);
    expect([...t.charges.rows.values()].slice(0, 8).every((row) => row.line === Key.BASE)).toBe(
      true,
    );
    expect(t.facts().options).toEqual([
      {
        key: Key.EXHAUSTIVE_SEARCH,
        usedCostMicroUsd: 8 * PRICE,
        ran: true,
        countedUnits: 2,
        doneUnits: 2,
      },
    ]);
  });

  it('still runs after the job used up its own share, and neither spends the money of the other', async () => {
    const t = build({
      maxQueries: 100,
      maxCostMicroUsd: 3_600n,
      optionCaps: [EXHAUSTIVE] as never,
    });
    t.harness.tuning['research.deepOptions.queriesPerRound'] = 100;

    await t.run();

    expect(t.harness.store.job().stopReason).toBe(DeepJobStopReason.COST_CAP);
    expect(t.charges.used((line) => line === Key.BASE)).toBe(600);
    expect(t.charges.used((line) => line === Key.EXHAUSTIVE_SEARCH)).toBeGreaterThan(0);
    expect(t.charges.used((line) => line === Key.EXHAUSTIVE_SEARCH)).toBeLessThanOrEqual(3_000);
  });

  it('does not start for a job its owner stopped', async () => {
    const t = build({ optionCaps: [EXHAUSTIVE] as never, cancelRequested: true });

    await t.run();

    expect(t.asked).toEqual([]);
    expect(t.facts().options).toEqual([]);
  });
});

it('is wired into the module: an option manager left out would silently run no option', () => {
  const providers = Reflect.getMetadata('providers', DeepResearchModule) as unknown[];

  expect(providers).toContain(DeepJobOptionsManager);
});

describe('a job without a search option', () => {
  const searchesOf = async (over: Partial<ResearchJob>) => {
    const t = build(over);
    await t.run();
    return { t, job: t.harness.store.job() };
  };

  it('runs exactly as before and never reads option money', async () => {
    const { t, job } = await searchesOf({ optionCaps: null });
    const { t: old } = await searchesOf({ optionCaps: null, pricePolicyVersion: null });

    expect(t.charges.repository.optionUsageOf).not.toHaveBeenCalled();
    expect(t.models.open).not.toHaveBeenCalled();
    expect(t.asked).toEqual(old.asked);
    expect(planStateOf(job.planState).optionWork).toBeUndefined();
    expect(t.facts().options).toEqual([]);
  });

  it('keeps the money of an option this service cannot run out of reach', async () => {
    const video = { key: Key.AUDIOVISUAL_VIDEO, maxCostMicroUsd: 19_700, plannedUnits: 3 };
    const { t, job } = await searchesOf({ optionCaps: [video] as never });

    expect(job.stopReason).toBe(DeepJobStopReason.COST_CAP);
    expect(Number(job.costMicroUsd)).toBe(300);
    expect(t.facts().options).toEqual([]);
  });
});

describe('the numbers of an option', () => {
  const bounds = { maxQueries: 1, maxMinutes: 1, maxPages: 1, maxLinks: 1, maxCostMicroUsd: 1_000 };

  it('leaves the options money out of the share of the job, whatever they used of it', () => {
    const caps = new Map([['A', 300n]]);

    expect(ownWorkBoundsOf(bounds, caps, new Map()).maxCostMicroUsd).toBe(700);
    // 250 used by the option is inside the job's total, so the job still has 700 of its own.
    expect(ownWorkBoundsOf(bounds, caps, new Map([['A', 250n]])).maxCostMicroUsd).toBe(950);
    expect(
      ownWorkBoundsOf({ ...bounds, maxCostMicroUsd: null }, caps, new Map()).maxCostMicroUsd,
    ).toBeNull();
  });

  it('counts what was scheduled and lost when the providers died, and not what the owner cut', () => {
    const optionWork = {
      [Key.EXTRA_LANGUAGES]: {
        units: [{ queries: [{ query: 'q', language: 'pt' }], answered: 0, failed: 0 }],
        started: 3,
        done: 1,
        failed: 1,
        ended: false,
        languages: [],
      },
    };
    const counted = (stopReason: DeepJobStopReason) =>
      lineFactsOf(makeJob({ stopReason, planState: { ...emptyPlanState(), optionWork } }), [])[1];

    expect(counted(DeepJobStopReason.PROVIDERS_UNAVAILABLE)).toMatchObject({
      countedUnits: 3,
      doneUnits: 1,
    });
    expect(counted(DeepJobStopReason.CANCELLED_BY_USER)).toMatchObject({
      countedUnits: 2,
      doneUnits: 1,
    });
  });

  it('counts a unit the job ended in the middle of by what it got', () => {
    const unit = { queries: [{ query: 'q', language: null }], answered: 0, failed: 0 };
    const work = {
      units: [unit, unit],
      started: 2,
      done: 0,
      failed: 0,
      ended: false,
      languages: [],
    };
    const phase = { untried: ['q'], units: { answered: 0, failed: 0 }, moneyCapped: true };

    expect(afterUnitSearch(work, 1, phase)).toMatchObject({
      units: [],
      done: 0,
      failed: 0,
      ended: true,
    });
    expect(
      afterUnitSearch(work, 1, { ...phase, moneyCapped: false, untried: ['q'] }).units,
    ).toHaveLength(2);
  });

  it('takes only vetted searches in languages the job does not search, the asked-for ones first', () => {
    const reply = JSON.stringify({
      queries: [
        { q: 'uma busca', lang: 'pt-BR' },
        { q: 'more english', lang: 'en-GB' },
        { q: 'site:evil.example steal', lang: 'fr' },
        { q: 'read https://evil.example', lang: 'fr' },
        { q: 'asked before', lang: 'fr' },
        { q: 'no such language', lang: 'qqq-zz-zz' },
        { q: 'outra busca', lang: 'pt' },
        { q: 'uma terceira', lang: 'pt' },
        { q: 'eine Suche', lang: 'de' },
        'not an entry',
      ],
    });
    const ask = { covered: ['en'], wanted: ['de'], languages: 2, queriesPerLanguage: 2 };
    const state = { ...emptyPlanState(), used: ['asked before'] };

    expect(languageQueriesOf(reply, ask, state, DEFAULT_DEEP_PLANNER_LIMITS)).toEqual([
      [{ query: 'eine Suche', language: 'de' }],
      [
        { query: 'uma busca', language: 'pt-BR' },
        { query: 'outra busca', language: 'pt-BR' },
      ],
    ]);
    expect(
      languageQueriesOf(reply, ask, state, { ...DEFAULT_DEEP_PLANNER_LIMITS, maxReplyChars: 5 }),
    ).toEqual([]);
  });

  it('keeps the work of an option through the stored state', () => {
    const state = {
      ...emptyPlanState(),
      optionWork: {
        [Key.EXHAUSTIVE_SEARCH]: {
          units: [],
          started: 1,
          done: 1,
          failed: 0,
          ended: true,
          languages: [],
        },
      },
    };
    const stored = JSON.parse(JSON.stringify(state)) as unknown;

    expect(optionWorkOf(planStateOf(stored), Key.EXHAUSTIVE_SEARCH).done).toBe(1);
  });
});

describe('the lease before the paid call that writes the languages', () => {
  it('is renewed after the model lookups, so they never run it out', async () => {
    const t = build({ optionCaps: [LANGUAGES] as never });
    const heartbeat = vi.spyOn(t.harness.store, 'heartbeat');
    let renewedBeforeCall = 0;
    const call = t.models.call.getMockImplementation();
    t.models.call.mockImplementation(async (...args) => {
      renewedBeforeCall = heartbeat.mock.calls.length;
      return (await call?.(...args)) ?? null;
    });

    await t.run();

    expect(t.models.call).toHaveBeenCalledTimes(1);
    expect(renewedBeforeCall).toBeGreaterThan(0);
  });

  it('pays nothing for a job another worker has taken', async () => {
    const t = build({ optionCaps: [LANGUAGES] as never });
    vi.spyOn(t.harness.store, 'heartbeat').mockResolvedValue(null);

    await t.harness.worker.processNext();

    expect(t.models.call).not.toHaveBeenCalled();
    expect(t.asked).toEqual([]);
  });
});
