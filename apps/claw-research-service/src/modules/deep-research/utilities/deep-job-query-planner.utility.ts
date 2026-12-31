import { clampSearchQuery } from '../../../common/utilities/search-query.utility';
import { significantTokens } from '../../research/utilities/thread-memory.utility';
import {
  DEEP_JOB_DIGITS_ONLY_PATTERN,
  DEEP_JOB_HEAD_END_MARKS,
  DEEP_JOB_TERM_MAX_CHARS,
  DEEP_JOB_TERM_MIN_CHARS,
  DEEP_JOB_TOPIC_HEAD_MAX_CHARS,
  DEEP_JOB_TOPIC_HEAD_WORDS,
  DEEP_JOB_VARIANT_PREFIX_CHARS,
} from '../constants/deep-research.constants';
import { DEFAULT_DEEP_JOB_RUN_LIMITS } from './deep-job-run-limits.utility';
import { emptyPlanState } from './deep-job-plan-state.utility';
import type { DeepResearchScope } from '../types/deep-research-scope.types';
import type {
  DeepJobPlanState,
  DeepJobRefillInput,
  DeepJobSeeds,
  DeepJobSitePlatform,
  DeepJobTitle,
} from '../types/deep-research.types';

/**
 * Which searches a job runs, decided in code (no model call). The user's topic
 * and questions go first. A later query adds ONE word that titles of several
 * sites share, or limits a seed to a registry site. So a page can never write a
 * query: at most it adds one word made of letters and digits.
 */

/** Two queries that differ only in case or spacing are one query. */
export const queryKeyOf = (query: string): string =>
  query.toLowerCase().replaceAll(/\s+/gu, ' ').trim();

/** The first words of a seed, without closing punctuation, short enough to carry one more term. */
export function headOf(seed: string): string {
  const words = clampSearchQuery(seed).query.split(' ').slice(0, DEEP_JOB_TOPIC_HEAD_WORDS);
  const head = words.join(' ').slice(0, DEEP_JOB_TOPIC_HEAD_MAX_CHARS).trim();
  let end = head.length;
  while (end > 0 && DEEP_JOB_HEAD_END_MARKS.has(head.charAt(end - 1))) {
    end -= 1;
  }
  return head.slice(0, end);
}

/** "battery" adds nothing to a query that already says "batteries". */
const isVariantOf = (term: string, words: ReadonlySet<string>): boolean => {
  const start = term.slice(0, DEEP_JOB_VARIANT_PREFIX_CHARS);
  return (
    start.length === DEEP_JOB_VARIANT_PREFIX_CHARS &&
    [...words].some((word) => word.startsWith(start))
  );
};

/** Keeps the first of several forms of one word, and none the seeds already have. */
const distinctWords = (terms: readonly string[], known: ReadonlySet<string>): string[] => {
  const seen = new Set(known);
  return terms.filter((term) => {
    const fresh = !isVariantOf(term, seen);
    seen.add(term);
    return fresh;
  });
};

/** Adds the queries not yet scheduled to the end of the queue. */
export function schedule(state: DeepJobPlanState, queries: readonly string[]): DeepJobPlanState {
  const used = new Set(state.used);
  const added: string[] = [];
  for (const query of queries) {
    const key = queryKeyOf(query);
    if (key.length > 0 && !used.has(key)) {
      used.add(key);
      added.push(query);
    }
  }
  return added.length === 0
    ? state
    : { ...state, pending: [...state.pending, ...added], used: [...used] };
}

/** The state of a new job: its owner's own words, in order, each once. */
export function initialPlanState(seeds: DeepJobSeeds, scope?: DeepResearchScope): DeepJobPlanState {
  return schedule(
    { ...emptyPlanState(), ...(scope === undefined ? {} : { scope }) },
    [seeds.topic, ...seeds.questions].map((seed) => clampSearchQuery(seed).query),
  );
}

const isTerm = (term: string): boolean => {
  const length = [...term].length;
  return (
    length >= DEEP_JOB_TERM_MIN_CHARS &&
    length <= DEEP_JOB_TERM_MAX_CHARS &&
    !DEEP_JOB_DIGITS_ONLY_PATTERN.test(term)
  );
};

/**
 * Terms that titles of at least two different sites share and no seed already
 * has, most widely shared first.
 */
export function sharedTitleTerms(
  titles: readonly DeepJobTitle[],
  seeds: DeepJobSeeds,
  minHosts: number = DEFAULT_DEEP_JOB_RUN_LIMITS.termMinHosts,
): string[] {
  const known = significantTokens([seeds.topic, ...seeds.questions].join(' '));
  const hostsByTerm = new Map<string, Set<string>>();
  for (const { host, title } of titles) {
    for (const term of significantTokens(title ?? '')) {
      if (!known.has(term) && isTerm(term)) {
        const hosts = hostsByTerm.get(term) ?? new Set<string>();
        hosts.add(host);
        hostsByTerm.set(term, hosts);
      }
    }
  }
  const shared = [...hostsByTerm.entries()]
    .filter(([, hosts]) => hosts.size >= minHosts)
    .sort(([left, a], [right, b]) => b.size - a.size || left.localeCompare(right))
    .map(([term]) => term);
  return distinctWords(shared, known);
}

/** Follow-up queries: the topic's head plus one shared term, only ones never asked. */
export function derivedQueries(
  state: DeepJobPlanState,
  seeds: DeepJobSeeds,
  titles: readonly DeepJobTitle[],
  limit: number,
  minHosts: number = DEFAULT_DEEP_JOB_RUN_LIMITS.termMinHosts,
): string[] {
  const used = new Set(state.used);
  const head = headOf(seeds.topic);
  return sharedTitleTerms(titles, seeds, minHosts)
    .map((term) => `${head} ${term}`)
    .filter((query) => !used.has(queryKeyOf(query)))
    .slice(0, limit);
}

/** The next site-limited queries: every registry site for the topic, then for each question. */
export function siteQueries(
  cursor: number,
  seeds: DeepJobSeeds,
  sites: readonly DeepJobSitePlatform[],
  limit: number,
): string[] {
  const heads = [seeds.topic, ...seeds.questions].map((seed) => headOf(seed));
  const total = heads.length * sites.length;
  const queries: string[] = [];
  for (let index = cursor; index < total && queries.length < limit; index += 1) {
    const head = heads.at(Math.floor(index / sites.length));
    const site = sites.at(index % sites.length);
    if (head !== undefined && site !== undefined) {
      queries.push(`site:${site.domain} ${head}`);
    }
  }
  return queries;
}

/** Tops the queue up when it can no longer fill a slice. Unchanged while it still can. */
export function refillPlanState(input: DeepJobRefillInput): DeepJobPlanState {
  const { state, seeds, titles, sites } = input;
  const limits = input.limits ?? DEFAULT_DEEP_JOB_RUN_LIMITS;
  if (state.pending.length >= limits.sliceQueries) {
    return state;
  }
  const derived = derivedQueries(
    state,
    seeds,
    titles,
    limits.derivedPerRefill,
    limits.termMinHosts,
  );
  const sited = siteQueries(state.siteCursor, seeds, sites, limits.sitePerRefill);
  return {
    ...schedule(state, [...derived, ...sited]),
    siteCursor: state.siteCursor + sited.length,
  };
}
