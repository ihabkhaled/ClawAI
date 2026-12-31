import { gapReplySchema, planQuerySchema } from '../schemas/deep-plan.schema';
import { jsonOf } from '../../validation/utilities/claim-model-parse.utility';
import { derivedQueries, queryKeyOf, siteQueries } from './deep-job-query-planner.utility';
import { vetLanguage, vetQuery } from './deep-plan-vetting.utility';
import type { DeepResearchPriceLineKey } from '@claw/shared-types';
import type { DeepJobBounds, DeepJobQueryMeta } from '../types/deep-discovery.types';
import type {
  DeepJobOptionUnit,
  DeepJobOptionWork,
  DeepOptionLanguageAsk,
} from '../types/deep-job-option.types';
import type { DeepPlannerLimits } from '../types/deep-planner.types';
import type {
  DeepJobPlanState,
  DeepJobSearchPhase,
  DeepJobSitePlatform,
  DeepJobTitle,
} from '../types/deep-research.types';

const NO_WORK: DeepJobOptionWork = {
  units: [],
  started: 0,
  done: 0,
  failed: 0,
  ended: false,
  languages: [],
};

const sumOf = (amounts: Iterable<bigint>): number =>
  Number([...amounts].reduce((total, amount) => total + amount, 0n));

/** `pt` and `pt-BR` are one language to a search engine. */
export const primaryOf = (tag: string): string => (tag.split('-').at(0) ?? tag).toLowerCase();

export function optionWorkOf(
  state: DeepJobPlanState,
  key: DeepResearchPriceLineKey,
): DeepJobOptionWork {
  return new Map(Object.entries(state.optionWork ?? {})).get(key) ?? NO_WORK;
}

export function withOptionWork(
  state: DeepJobPlanState,
  key: DeepResearchPriceLineKey,
  work: DeepJobOptionWork,
): DeepJobPlanState {
  return { ...state, optionWork: { ...state.optionWork, [key]: work } };
}

/** The units of an option as the job was sold it; 0 when the option was not added or its units were not kept. */
export function plannedUnitsOf(stored: unknown, key: DeepResearchPriceLineKey): number {
  const rows: unknown[] = Array.isArray(stored) ? stored : [];
  const row = rows
    .map((entry) => (entry ?? {}) as Record<string, unknown>)
    .find((entry) => entry['key'] === key);
  const units = row?.['plannedUnits'];
  return typeof units === 'number' && Number.isSafeInteger(units) ? Math.max(0, units) : 0;
}

/**
 * The bounds of the job's own work: what the options were given is not its to spend, and what they used or hold is
 * not its spending. Added to the job's total, so every check that compares that total with the cap stays right.
 */
export function ownWorkBoundsOf(
  bounds: DeepJobBounds,
  caps: ReadonlyMap<string, bigint>,
  usage: ReadonlyMap<string, bigint>,
): DeepJobBounds {
  return bounds.maxCostMicroUsd === null
    ? bounds
    : {
        ...bounds,
        maxCostMicroUsd: bounds.maxCostMicroUsd - sumOf(caps.values()) + sumOf(usage.values()),
      };
}

const newUnit = (queries: DeepJobOptionUnit['queries']): DeepJobOptionUnit => ({
  queries,
  answered: 0,
  failed: 0,
});

/** The state with these units scheduled; none = there is nothing to search and the option is over. */
export function withUnits(
  state: DeepJobPlanState,
  key: DeepResearchPriceLineKey,
  queryLists: ReadonlyArray<DeepJobOptionUnit['queries']>,
): DeepJobPlanState {
  const work = optionWorkOf(state, key);
  const queries = queryLists.flat();
  const languages = queries.flatMap(({ language }) => language ?? []);
  return withOptionWork(
    { ...state, used: [...state.used, ...queries.map(({ query }) => queryKeyOf(query))] },
    key,
    {
      ...work,
      units: queryLists.map((list) => newUnit(list)),
      started: work.started + queryLists.length,
      ended: queryLists.length === 0,
      languages: [...new Set([...work.languages, ...languages])],
    },
  );
}

/**
 * A model's answer as one list of queries per extra language: vetted like every planner query, never one that was
 * already asked, never a language the job searches anyway, at most what was sold.
 */
export function languageQueriesOf(
  reply: string,
  ask: DeepOptionLanguageAsk,
  state: DeepJobPlanState,
  limits: Pick<DeepPlannerLimits, 'maxReplyChars' | 'maxQueryChars'>,
): Array<DeepJobOptionUnit['queries']> {
  const parsed =
    reply.length > limits.maxReplyChars ? null : gapReplySchema.safeParse(jsonOf(reply));
  const covered = new Set(ask.covered.map((tag) => primaryOf(tag)));
  const used = new Set(state.used);
  const byLanguage = new Map<string, DeepJobOptionUnit['queries']>();
  for (const raw of parsed?.data?.queries ?? []) {
    const entry = planQuerySchema.safeParse(raw);
    const query = vetQuery(entry.data?.q, limits.maxQueryChars);
    const language = vetLanguage(entry.data?.lang);
    if (query === null || language === null || covered.has(primaryOf(language))) {
      continue;
    }
    const list = byLanguage.get(primaryOf(language)) ?? [];
    if (!used.has(queryKeyOf(query)) && list.length < ask.queriesPerLanguage) {
      used.add(queryKeyOf(query));
      // One tag per unit, so its searches are counted as one language.
      byLanguage.set(primaryOf(language), [
        ...list,
        { query, language: list.at(0)?.language ?? language },
      ]);
    }
  }
  const wanted = new Set(ask.wanted.map((tag) => primaryOf(tag)));
  return [...byLanguage.entries()]
    .sort(([a], [b]) => Number(wanted.has(b)) - Number(wanted.has(a)))
    .map(([, queries]) => queries)
    .slice(0, ask.languages);
}

/**
 * One more round: the shared words of the pages found, now beside every question and sub-question and not only the
 * topic, then the next site searches. Only searches the job never sent.
 */
export function exhaustiveRoundOf(input: {
  state: DeepJobPlanState;
  topic: string;
  questions: readonly string[];
  titles: readonly DeepJobTitle[];
  sites: readonly DeepJobSitePlatform[];
  queries: number;
  termMinHosts: number;
}): { state: DeepJobPlanState; queries: DeepJobOptionUnit['queries'] } {
  const { state, topic, questions, titles } = input;
  const used = new Set(state.used);
  const found: string[] = [];
  for (const seed of new Set([topic, ...questions])) {
    const fresh = derivedQueries(
      { ...state, used: [...used] },
      { topic: seed, questions: [] },
      titles,
      input.queries - found.length,
      input.termMinHosts,
    );
    for (const query of fresh) {
      used.add(queryKeyOf(query));
      found.push(query);
    }
  }
  const sited = siteQueries(
    state.siteCursor,
    { topic, questions },
    input.sites,
    input.queries - found.length,
  );
  const queries = [...found, ...sited.filter((query) => !used.has(queryKeyOf(query)))];
  return {
    state: { ...state, siteCursor: state.siteCursor + sited.length },
    queries: queries.map((query) => ({ query, language: null })),
  };
}

/** What the engines are told about a unit's queries: the language of an extra-language search. */
export function unitMetaOf(unit: DeepJobOptionUnit): Record<string, DeepJobQueryMeta> {
  return Object.fromEntries(
    unit.queries.map(({ query, language }) => [
      queryKeyOf(query),
      { language, country: null, sourceType: null },
    ]),
  );
}

/**
 * The option after `sent` queries of its first unit were handed to the search. The unit is over when no query is left
 * or the option's money is used. A unit cut by that money before any search was tried leaves the count.
 */
export function afterUnitSearch(
  work: DeepJobOptionWork,
  sent: number,
  phase: Pick<DeepJobSearchPhase, 'untried' | 'units' | 'moneyCapped'>,
): DeepJobOptionWork {
  const [current, ...waiting] = work.units;
  if (current === undefined) {
    return work;
  }
  const untried = new Set(phase.untried);
  const unit: DeepJobOptionUnit = {
    queries: current.queries.filter(({ query }, index) => index >= sent || untried.has(query)),
    answered: current.answered + phase.units.answered,
    failed: current.failed + phase.units.failed,
  };
  if (!phase.moneyCapped && unit.queries.length > 0) {
    return { ...work, units: [unit, ...waiting] };
  }
  return {
    ...work,
    ...tallyWith(work, unit),
    units: phase.moneyCapped ? [] : waiting,
    ended: phase.moneyCapped,
  };
}

function tallyWith(
  work: Pick<DeepJobOptionWork, 'done' | 'failed'>,
  unit: DeepJobOptionUnit | undefined,
): Pick<DeepJobOptionWork, 'done' | 'failed'> {
  const answered = (unit?.answered ?? 0) > 0;
  return {
    done: work.done + (answered ? 1 : 0),
    failed: work.failed + (!answered && (unit?.failed ?? 0) > 0 ? 1 : 0),
  };
}

/**
 * The units of an option that count, and those done. A job that ended in the middle of a unit counts it by what it
 * got. `lostToOutage`: the providers died, so what was scheduled and never searched is our failure and counts.
 */
export function unitTotalsOf(
  work: DeepJobOptionWork,
  lostToOutage: boolean,
): { counted: number; done: number } {
  const { done, failed } = tallyWith(work, work.units.at(0));
  return { counted: lostToOutage ? Math.max(work.started, done + failed) : done + failed, done };
}
