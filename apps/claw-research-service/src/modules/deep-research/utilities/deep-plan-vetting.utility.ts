import { DeepResearchSourceType } from '@claw/shared-types';

import { jsonOf } from '../../validation/utilities/claim-model-parse.utility';
import { promptLine } from '../../validation/utilities/claim-model-prompt.utility';
import {
  DEEP_PLAN_ADDRESS_PATTERN,
  DEEP_PLAN_CONTROL_PATTERN,
  DEEP_PLAN_COUNTRY_PATTERN,
  DEEP_PLAN_LANGUAGE_PATTERN,
  DEEP_PLAN_NOT_A_COUNTRY,
  DEEP_PLAN_OPERATOR_PATTERN,
  DEEP_PLAN_QUERY_MIN_CHARS,
  DEEP_PLAN_QUOTE_PATTERN,
  DEEP_PLAN_SUBQUESTION_MAX_CHARS,
  DEEP_PLAN_SUBQUESTION_MIN_CHARS,
} from '../constants/deep-planner.constants';
import { gapReplySchema, planQuerySchema, planReplySchema } from '../schemas/deep-plan.schema';
import { queryKeyOf } from './deep-job-query-planner.utility';
import type { ResearchJob } from '../../../generated/prisma';
import type {
  DeepPlanDraft,
  DeepPlannerLimits,
  DeepPlanQuery,
  DeepPlanQueryOrigin,
} from '../types/deep-planner.types';

const SOURCE_TYPES: ReadonlySet<string> = new Set(Object.values(DeepResearchSourceType));
const DEFAULT_REPORT_LANGUAGE = 'en';

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
const regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

const lengthOf = (text: string): number => [...text].length;

/** A language tag the platform's own tables know ("en", "ar", "zh-Hans"); null for anything else. */
export function vetLanguage(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const tag = raw.trim();
  if (!DEEP_PLAN_LANGUAGE_PATTERN.test(tag)) {
    return null;
  }
  try {
    return languageNames.of(tag) === undefined ? null : tag;
  } catch {
    return null;
  }
}

/** An ISO 3166 country the platform's own tables know; null for anything else. */
export function vetCountry(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const code = raw.trim().toUpperCase();
  if (!DEEP_PLAN_COUNTRY_PATTERN.test(code) || DEEP_PLAN_NOT_A_COUNTRY.has(code)) {
    return null;
  }
  try {
    return regionNames.of(code) === undefined ? null : code;
  } catch {
    return null;
  }
}

/**
 * A model's query as words only. Quotation marks are removed; a query with an address, an operator, a control
 * character or a length outside the limits is refused, never repaired. Null = refused.
 */
export function vetQuery(raw: unknown, maxChars: number): string | null {
  if (typeof raw !== 'string' || DEEP_PLAN_CONTROL_PATTERN.test(raw)) {
    return null;
  }
  // Checked BEFORE the line is cleaned: cleaning removes angle brackets, which would hide them.
  const words = raw.replaceAll(DEEP_PLAN_QUOTE_PATTERN, ' ').replaceAll(/\s+/gu, ' ').trim();
  if (DEEP_PLAN_ADDRESS_PATTERN.test(words) || DEEP_PLAN_OPERATOR_PATTERN.test(words)) {
    return null;
  }
  const query = promptLine(words);
  const size = lengthOf(query);
  return size < DEEP_PLAN_QUERY_MIN_CHARS || size > maxChars ? null : query;
}

/** A sub-question as one plain line inside its bounds; null = refused. */
export function vetSubQuestion(raw: unknown): string | null {
  if (typeof raw !== 'string' || DEEP_PLAN_CONTROL_PATTERN.test(raw)) {
    return null;
  }
  const text = promptLine(raw);
  const size = lengthOf(text);
  return size < DEEP_PLAN_SUBQUESTION_MIN_CHARS || size > DEEP_PLAN_SUBQUESTION_MAX_CHARS
    ? null
    : text;
}

const unique = <T>(values: readonly T[], limit: number): T[] =>
  [...new Set(values)].slice(0, limit);

const vetted = <T>(
  values: readonly unknown[] | undefined,
  vet: (value: unknown) => T | null,
): T[] =>
  (values ?? []).flatMap((value) => {
    const kept = vet(value);
    return kept === null ? [] : [kept];
  });

/** One query entry as the plan stores it, with its metadata vetted too; null = the query is refused. */
function queryOf(
  raw: unknown,
  context: { limits: DeepPlannerLimits; languages: ReadonlySet<string>; subCount: number },
  origin: DeepPlanQueryOrigin,
): DeepPlanQuery | null {
  const entry = planQuerySchema.safeParse(raw);
  if (!entry.success) {
    return null;
  }
  const query = vetQuery(entry.data.q, context.limits.maxQueryChars);
  if (query === null) {
    return null;
  }
  const language = vetLanguage(entry.data.lang);
  const type = entry.data.type?.toUpperCase();
  const sub = entry.data.sub;
  return {
    query,
    language: language !== null && context.languages.has(language) ? language : null,
    country: vetCountry(entry.data.country),
    sourceType:
      type !== undefined && SOURCE_TYPES.has(type) ? (type as DeepResearchSourceType) : null,
    subQuestion: sub !== undefined && sub <= context.subCount ? sub - 1 : null,
    origin,
  };
}

/** The language of the report: the planner's when it is a known tag, else the job's, else English. */
export const reportLanguageOf = (planner: unknown, job: Pick<ResearchJob, 'language'>): string =>
  vetLanguage(planner) ?? vetLanguage(job.language) ?? DEFAULT_REPORT_LANGUAGE;

/**
 * The planner's answer as a vetted plan, or null when it cannot be used at all (too long, not JSON, not an object,
 * or not one query left). Every query is checked by code; model text never reaches a search as it was written.
 */
export function planFromReply(
  reply: string,
  job: Pick<ResearchJob, 'language' | 'topic'>,
  limits: DeepPlannerLimits,
): DeepPlanDraft | null {
  if (reply.length > limits.maxReplyChars) {
    return null;
  }
  const parsed = planReplySchema.safeParse(jsonOf(reply));
  if (!parsed.success) {
    return null;
  }
  const language = reportLanguageOf(parsed.data.reportLanguage, job);
  const languages = unique(
    [language, ...vetted(parsed.data.languages, vetLanguage)],
    limits.maxLanguages,
  );
  const countries = unique(vetted(parsed.data.countries, vetCountry), limits.maxCountries);
  const subQuestions = unique(
    vetted(parsed.data.subQuestions, vetSubQuestion),
    limits.maxSubQuestions,
  );
  const known = new Set<string>([queryKeyOf(job.topic)]);
  const context = { limits, languages: new Set(languages), subCount: subQuestions.length };
  const queries = (parsed.data.queries ?? [])
    .map((raw) => queryOf(raw, context, 'MODEL'))
    .filter((query): query is DeepPlanQuery => query !== null)
    .filter((query) => {
      const key = queryKeyOf(query.query);
      const fresh = !known.has(key);
      known.add(key);
      return fresh;
    })
    .slice(0, limits.maxQueries);
  return queries.length === 0
    ? null
    : {
        version: 1,
        source: 'MODEL',
        language,
        subQuestions,
        queries,
        languages,
        countries,
        ...(parsed.data.recency === undefined && parsed.data.eventDate === undefined
          ? {}
          : {
              dateHint: {
                recency: parsed.data.recency ?? 'all',
                eventDate: parsed.data.eventDate ?? null,
              },
            }),
      };
}

/** What the job runs on when there is no planner, or its answer was unusable: its own words and today's queries. */
export function codePlanOf(
  job: Pick<ResearchJob, 'language' | 'questions' | 'languages' | 'countries'>,
  limits: DeepPlannerLimits,
): DeepPlanDraft {
  const language = reportLanguageOf(null, job);
  return {
    version: 1,
    source: 'CODE',
    language,
    subQuestions: unique(vetted(job.questions, vetSubQuestion), limits.maxSubQuestions),
    queries: [],
    languages: unique([language, ...job.languages], limits.maxLanguages),
    countries: unique(vetted(job.countries, vetCountry), limits.maxCountries),
  };
}

/** The search a redirected job makes without a planner model: the topic with its new focus, or the focus alone. */
export function focusQueriesOf(
  job: Pick<ResearchJob, 'topic' | 'focus'>,
  limits: DeepPlannerLimits,
): DeepPlanQuery[] {
  const query =
    vetQuery(`${job.topic} ${job.focus ?? ''}`, limits.maxQueryChars) ??
    vetQuery(job.focus, limits.maxQueryChars);
  return query === null
    ? []
    : [
        {
          query,
          language: null,
          country: null,
          sourceType: null,
          subQuestion: null,
          origin: 'CODE',
        },
      ];
}

/** Gap queries from the model's answer, vetted like the planner's; sub-question numbers are the weak ones sent. */
export function gapQueriesFromReply(
  reply: string,
  weak: readonly number[],
  limits: DeepPlannerLimits,
  languages: readonly string[],
): DeepPlanQuery[] {
  if (reply.length > limits.maxReplyChars) {
    return [];
  }
  const parsed = gapReplySchema.safeParse(jsonOf(reply));
  if (!parsed.success) {
    return [];
  }
  const context = { limits, languages: new Set(languages), subCount: weak.length };
  return (parsed.data.queries ?? []).flatMap((raw) => {
    const query = queryOf(raw, context, 'GAP');
    if (query === null) {
      return [];
    }
    // The model numbered the weak ones it saw 1..n; the plan numbers all sub-questions.
    const position = query.subQuestion === null ? undefined : weak.at(query.subQuestion);
    return [{ ...query, subQuestion: position ?? null }];
  });
}
