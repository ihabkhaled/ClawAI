import { z } from 'zod';

import { clampSearchQuery } from '../../../common/utilities/search-query.utility';
import { ResearchSourceType } from '../../../generated/prisma';
import { DEEP_JOB_LABEL_MAX_CHARS } from '../constants/deep-discovery.constants';
import { isWebUrl } from './deep-job-sources.utility';
import { queryKeyOf } from './deep-job-query-planner.utility';
import type { DeepJobQueryMeta, DeepJobQuerySpec } from '../types/deep-discovery.types';
import type { DeepDateWindow } from '../types/deep-research-scope.types';
import type { DeepJobPlanState } from '../types/deep-research.types';

/** The most planner queries one plan may hold; the plan is model output and hostile input. */
// invariant(security): bounds the size of the stored plan whatever a model returns.
export const DEEP_JOB_PLAN_MAX_QUERIES = 1000;

const LANGUAGE_PART = /^[A-Za-z]{2,3}$/u;
const SUBTAG_PART = /^[A-Za-z0-9]{2,8}$/u;

/** A language or country tag such as `ar`, `pt-BR` or `zh-Hant-TW`: a 2-3 letter head, then 2-8 character parts. */
const isLabel = (value: string): boolean => {
  const [head = '', ...rest] = value.split('-');
  return LANGUAGE_PART.test(head) && rest.every((part) => SUBTAG_PART.test(part));
};

const labelSchema = z.string().trim().min(2).max(DEEP_JOB_LABEL_MAX_CHARS).refine(isLabel);

const specSchema = z.object({
  query: z.string().min(2),
  language: labelSchema.nullish(),
  country: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/u)
    .nullish(),
  sourceType: z.nativeEnum(ResearchSourceType).nullish(),
});

const planSchema = z.object({ queries: z.array(z.unknown()) });

/**
 * The seam where the planner supplies queries: the `queries` list of the job's `researchPlan`. Each entry is
 * checked one by one (an entry that fails is dropped, never the plan), cut to the query length limit, refused when
 * it holds a web address, and each query is kept once. Nothing here is an instruction: a query is only text sent
 * to a search engine. An absent or unreadable plan gives an empty list, and the code-written queries run alone.
 */
export function plannedQueriesOf(plan: unknown): DeepJobQuerySpec[] {
  const parsed = planSchema.safeParse(plan);
  if (!parsed.success) {
    return [];
  }
  const seen = new Set<string>();
  const specs: DeepJobQuerySpec[] = [];
  for (const entry of parsed.data.queries.slice(0, DEEP_JOB_PLAN_MAX_QUERIES)) {
    const item = specSchema.safeParse(entry);
    if (!item.success) {
      continue;
    }
    const query = clampSearchQuery(item.data.query).query;
    const key = queryKeyOf(query);
    if (key.length === 0 || seen.has(key) || /\bhttps?:\/\//iu.test(query) || isWebUrl(query)) {
      continue;
    }
    seen.add(key);
    specs.push({
      query,
      language: item.data.language?.toLowerCase() ?? null,
      country: item.data.country?.toUpperCase() ?? null,
      sourceType: item.data.sourceType ?? null,
    });
  }
  return specs;
}

export const metaOfSpec = (spec: DeepJobQuerySpec): DeepJobQueryMeta => ({
  language: spec.language,
  country: spec.country,
  sourceType: spec.sourceType,
});

/** The filters an engine row receives for a query: only the language and country the plan named. */
export function engineFiltersOf(
  meta: DeepJobQueryMeta | undefined,
  window?: DeepDateWindow | null,
): Record<string, unknown> {
  return {
    ...(typeof window?.from === 'string' ? { publishedFrom: window.from } : {}),
    ...(typeof window?.to === 'string' ? { publishedTo: window.to } : {}),
    ...(meta?.language === null || meta?.language === undefined
      ? {}
      : { language: meta.language.split('-')[0] }),
    ...(meta?.country === null || meta?.country === undefined ? {} : { country: meta.country }),
  };
}

/**
 * The planner's queries at the FRONT of the queue (once each: a query the job already scheduled is skipped), with
 * what the planner said about each kept beside the state. The code-written queries stay behind them as the
 * fallback, and refill the queue when the planner's list runs out or the planner wrote none.
 */
export function withPlannerQueries(
  state: DeepJobPlanState,
  specs: readonly DeepJobQuerySpec[],
): DeepJobPlanState {
  const used = new Set(state.used);
  const meta = new Map(Object.entries(state.meta ?? {}));
  const added: string[] = [];
  for (const spec of specs) {
    const key = queryKeyOf(spec.query);
    if (!used.has(key)) {
      used.add(key);
      added.push(spec.query);
      meta.set(key, metaOfSpec(spec));
    }
  }
  return added.length === 0
    ? state
    : {
        ...state,
        pending: [...added, ...state.pending],
        used: [...used],
        meta: Object.fromEntries(meta),
      };
}
