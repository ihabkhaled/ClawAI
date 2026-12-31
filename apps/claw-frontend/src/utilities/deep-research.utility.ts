import { DeepResearchDateScope, DeepResearchLanguageScope } from '@claw/shared-types';

import { DEEP_RESEARCH_ERROR_KEYS } from '@/constants/deep-research-chat.constants';
import {
  DEEP_RESEARCH_ACTIVE_STATUSES,
  DEEP_RESEARCH_FOCUS_MAX,
  DEEP_RESEARCH_MAX_QUESTIONS,
  DEEP_RESEARCH_PLAN_BOUNDS,
  DEEP_RESEARCH_QUERIES_MIN,
  DEEP_RESEARCH_QUESTION_MAX,
  DEEP_RESEARCH_QUESTION_MIN,
  DEEP_RESEARCH_REFUSAL_KEYS,
  DEEP_RESEARCH_REFUSAL_PREFIX,
  DEEP_RESEARCH_SETTING_BOUNDS,
  DEEP_RESEARCH_REPORT_START_WINDOW_MS,
  DEEP_RESEARCH_TOPIC_MIN,
} from '@/constants/deep-research.constants';
import {
  DeepResearchAvailability,
  DeepResearchJobStatus,
  DeepResearchPlanField,
  DeepResearchReportStatus,
  DeepResearchSettingField,
} from '@/enums/deep-research.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type {
  DeepResearchFormDraft,
  DeepResearchJob,
  DeepResearchJobDetail,
  DeepResearchPlanDraft,
  DeepResearchPlanLimit,
  DeepResearchScopeDraft,
  DeepResearchScopeWire,
  DeepResearchSettings,
  DeepResearchSettingsDraft,
  StartDeepResearchRequest,
} from '@/types/deep-research.types';
import { isOutOfRange } from '@/utilities/deep-research-bounds.utility';

const MICRO_USD = 1_000_000;

export const isActiveDeepJob = (job: Pick<DeepResearchJob, 'status'>): boolean =>
  DEEP_RESEARCH_ACTIVE_STATUSES.has(job.status);

/** True while a finished job's report is being written, or may be about to start. */
export function isAwaitingDeepReport(job: DeepResearchJobDetail, now: number): boolean {
  if (job.report?.status === DeepResearchReportStatus.WRITING) {
    return true;
  }
  return (
    !job.report &&
    job.status === DeepResearchJobStatus.COMPLETED &&
    job.finishedAt !== null &&
    now - Date.parse(job.finishedAt) < DEEP_RESEARCH_REPORT_START_WINDOW_MS
  );
}

/** One question per line; short lines are ignored and at most twenty are sent. */
export function questionsOf(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim().slice(0, DEEP_RESEARCH_QUESTION_MAX))
    .filter((line) => line.length >= DEEP_RESEARCH_QUESTION_MIN)
    .slice(0, DEEP_RESEARCH_MAX_QUESTIONS);
}

/** True for a typed number of searches the server would refuse; an empty field is the default. */
const isQueriesOutOfRange = (typed: string, maxQueriesAllowed: number): boolean =>
  isOutOfRange(typed, [DEEP_RESEARCH_QUERIES_MIN, maxQueriesAllowed]);

/** The searches the job about to start may run: the typed number when it is one the server takes, else the default. */
export function plannedQueriesOf(
  typed: string,
  startMaxQueries: number,
  maxQueriesAllowed: number,
): number {
  return typed.trim() === '' || isQueriesOutOfRange(typed, maxQueriesAllowed)
    ? startMaxQueries
    : Number(typed);
}

/** The language and date part of a start; automatic sends nothing. Null while a choice is incomplete. */
export function scopeFieldsOf(draft: DeepResearchScopeDraft): DeepResearchScopeWire | null {
  const chosen = draft.languageScope === DeepResearchLanguageScope.CHOSEN;
  const custom = draft.dateScope === DeepResearchDateScope.CUSTOM;
  const { dateFrom, dateTo } = draft;
  const noDate = dateFrom === '' && dateTo === '';
  const backwards = dateFrom !== '' && dateTo !== '' && dateFrom > dateTo;
  if ((chosen && draft.researchLanguages.length === 0) || (custom && (noDate || backwards))) {
    return null;
  }
  return {
    ...(draft.languageScope === DeepResearchLanguageScope.AUTOMATIC
      ? {}
      : { languageScope: draft.languageScope }),
    ...(chosen ? { researchLanguages: draft.researchLanguages } : {}),
    ...(draft.dateScope === DeepResearchDateScope.AUTO ? {} : { dateScope: draft.dateScope }),
    ...(custom && dateFrom !== '' ? { dateFrom } : {}),
    ...(custom && dateTo !== '' ? { dateTo } : {}),
  };
}

/** The language and date part of a chat or surface send; nothing when unpicked or incomplete. */
export function researchScopeOf(research: {
  scope?: DeepResearchScopeDraft;
}): DeepResearchScopeWire {
  return research.scope === undefined ? {} : (scopeFieldsOf(research.scope) ?? {});
}

/** The request the form stands for; null while it is not complete. */
export function startRequestOf(
  draft: DeepResearchFormDraft,
  maxQueriesAllowed: number,
): StartDeepResearchRequest | null {
  const topic = draft.topic.trim();
  const asked = draft.maxQueries.trim() === '' ? null : Number(draft.maxQueries);
  const askedValid = !isQueriesOutOfRange(draft.maxQueries, maxQueriesAllowed);
  const scope = scopeFieldsOf(draft);
  if (topic.length < DEEP_RESEARCH_TOPIC_MIN || !askedValid || scope === null) {
    return null;
  }
  const questions = questionsOf(draft.questions);
  const focus = draft.focus.trim().slice(0, DEEP_RESEARCH_FOCUS_MAX);
  return {
    topic,
    ...(draft.model === null ? {} : { model: draft.model }),
    ...(focus === '' ? {} : { focus }),
    ...(questions.length > 0 ? { questions } : {}),
    ...(asked === null ? {} : { maxQueries: asked }),
    ...scope,
  };
}

/**
 * The translation of a start refusal; null for any other failure. A refusal chat-service raises before the job is
 * opened (the model, the token allowance, the writer's credit) is read from the same table the chat uses.
 */
export function deepResearchRefusalKey(error: unknown): string | null {
  if (!(error instanceof ApiClientError) || error.code === undefined) {
    return null;
  }
  const reason = error.code.startsWith(DEEP_RESEARCH_REFUSAL_PREFIX)
    ? error.code.slice(DEEP_RESEARCH_REFUSAL_PREFIX.length)
    : '';
  return (
    Object.entries(DEEP_RESEARCH_REFUSAL_KEYS).find(([key]) => key === reason)?.[1] ??
    DEEP_RESEARCH_ERROR_KEYS.find(([code]) => code === error.code)?.[1] ??
    null
  );
}

/** A whole number of 0 or more; null for anything else, so nothing wrong is ever saved. */
const wholeNumber = (text: string): number | null => {
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= 0 ? value : null;
};

/** USD as typed to micro-USD; empty means no cap; undefined means unreadable. */
const microUsdOf = (text: string): number | null | undefined => {
  if (text.trim() === '') {
    return null;
  }
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * MICRO_USD) : undefined;
};

const usdText = (microUsd: number | null): string =>
  microUsd === null ? '' : String(microUsd / MICRO_USD);

const textsOf = <F extends string>(
  fields: readonly F[],
  source: Record<F, number>,
): Record<F, string> =>
  Object.fromEntries(
    fields.map((field) => [field, String(Object.entries(source).find(([k]) => k === field)?.[1])]),
  ) as Record<F, string>;

const numbersOf = <F extends string>(
  fields: readonly F[],
  draft: Record<F, string>,
): Record<F, number> | null => {
  const values = fields.map((field) => {
    const typed = Object.entries<unknown>(draft).find(([key]) => key === field)?.[1];
    return [field, typeof typed === 'string' ? wholeNumber(typed) : null] as const;
  });
  return values.every(([, value]) => value !== null)
    ? (Object.fromEntries(values) as Record<F, number>)
    : null;
};

/** The switch's state from a stored settings row: the new field when present, else the old on/off flag. */
const availabilityOfSettings = (settings: DeepResearchSettings): DeepResearchAvailability =>
  settings.availability ??
  (settings.enabled ? DeepResearchAvailability.EVERYONE : DeepResearchAvailability.OFF);

export function settingsDraftOf(settings: DeepResearchSettings): DeepResearchSettingsDraft {
  return {
    ...textsOf(Object.values(DeepResearchSettingField), settings),
    availability: availabilityOfSettings(settings),
    budgetUsd: usdText(settings.platformMonthlyBudgetMicroUsd),
  };
}

export function settingsRequestOf(draft: DeepResearchSettingsDraft): DeepResearchSettings | null {
  const numbers = numbersOf(Object.values(DeepResearchSettingField), draft);
  const budget = microUsdOf(draft.budgetUsd);
  const outside = Object.values(DeepResearchSettingField).some((field) =>
    isOutOfRange(draft[field], DEEP_RESEARCH_SETTING_BOUNDS[field]),
  );
  return outside || numbers === null || budget === undefined
    ? null
    : {
        ...numbers,
        enabled: draft.availability === DeepResearchAvailability.EVERYONE,
        availability: draft.availability,
        platformMonthlyBudgetMicroUsd: budget,
      };
}

export function planDraftOf(plan: DeepResearchPlanLimit): DeepResearchPlanDraft {
  return {
    ...textsOf(Object.values(DeepResearchPlanField), {
      maxQueries: plan.maxQueries,
      maxPages: plan.maxPages,
      maxMinutes: plan.maxMinutes,
    }),
    maxCostUsd: usdText(plan.maxCostMicroUsd),
  };
}

export function planRequestOf(draft: DeepResearchPlanDraft): DeepResearchPlanLimit | null {
  const numbers = numbersOf(Object.values(DeepResearchPlanField), draft);
  const cost = microUsdOf(draft.maxCostUsd);
  const outside = Object.values(DeepResearchPlanField).some((field) =>
    isOutOfRange(draft[field], DEEP_RESEARCH_PLAN_BOUNDS[field]),
  );
  return outside || numbers === null || cost === undefined
    ? null
    : { ...numbers, maxCostMicroUsd: cost };
}
