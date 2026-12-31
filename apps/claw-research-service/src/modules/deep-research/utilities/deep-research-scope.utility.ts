import {
  DEEP_RESEARCH_LANGUAGES,
  DeepResearchDateScope,
  DeepResearchLanguageScope,
} from '@claw/shared-types';

import {
  DEEP_DATE_SCOPE_DAYS,
  DEEP_EVENT_LEAD_DAYS,
  DEEP_HISTORICAL_EVENT_DAYS,
} from '../constants/deep-research-scope.constants';
import type {
  DeepDateWindow,
  DeepPlanDateHint,
  DeepResearchScope,
} from '../types/deep-research-scope.types';

const MS_PER_DAY = 86_400_000; // invariant(unit): milliseconds in a day

const PRESETS: ReadonlyMap<DeepResearchDateScope, number> = new Map([
  [DeepResearchDateScope.DAY, DEEP_DATE_SCOPE_DAYS.day],
  [DeepResearchDateScope.WEEK, DEEP_DATE_SCOPE_DAYS.week],
  [DeepResearchDateScope.MONTH, DEEP_DATE_SCOPE_DAYS.month],
  [DeepResearchDateScope.YEAR, DEEP_DATE_SCOPE_DAYS.year],
]);

const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The scope of a request, or undefined when everything is automatic (nothing is then stored). */
export function scopeOf(input: DeepResearchScope): DeepResearchScope | undefined {
  const language =
    input.languageScope === undefined || input.languageScope === DeepResearchLanguageScope.AUTOMATIC
      ? {}
      : {
          languageScope: input.languageScope,
          ...(input.languageScope === DeepResearchLanguageScope.CHOSEN
            ? { languages: [...new Set(input.languages ?? [])] }
            : {}),
        };
  const date =
    input.dateScope === undefined || input.dateScope === DeepResearchDateScope.AUTO
      ? {}
      : {
          dateScope: input.dateScope,
          ...(input.dateScope === DeepResearchDateScope.CUSTOM
            ? {
                ...(input.dateFrom === undefined ? {} : { dateFrom: input.dateFrom }),
                ...(input.dateTo === undefined ? {} : { dateTo: input.dateTo }),
              }
            : {}),
        };
  const scope = { ...language, ...date };
  return Object.keys(scope).length === 0 ? undefined : scope;
}

/** The languages the person asked for, the report language first; null = the planner decides. */
export function wantedLanguagesOf(
  scope: DeepResearchScope | undefined,
  reportLanguage: string,
): string[] | null {
  switch (scope?.languageScope) {
    case DeepResearchLanguageScope.SINGLE:
      return [reportLanguage];
    case DeepResearchLanguageScope.CHOSEN:
      return [...new Set(scope.languages ?? [])];
    case DeepResearchLanguageScope.ALL:
      return [...new Set([reportLanguage, ...DEEP_RESEARCH_LANGUAGES])];
    default:
      return null;
  }
}

/**
 * The publication window of a job. The person's choice wins. In AUTO an event older than a year is history (no
 * window: records of the time and later readings both count); a recent event starts the window a month before it;
 * otherwise the planner's recency applies. `now` is the job's start, so every slice asks the same window.
 */
export function dateWindowOf(
  scope: DeepResearchScope | undefined,
  hint: DeepPlanDateHint | undefined,
  now: Date,
): DeepDateWindow | null {
  const chosen = scope?.dateScope;
  if (chosen === DeepResearchDateScope.ALL_TIME) {
    return null;
  }
  if (chosen === DeepResearchDateScope.CUSTOM) {
    const from = scope?.dateFrom ?? null;
    const to = scope?.dateTo ?? null;
    return from === null && to === null ? null : { from, to, strict: true };
  }
  const days = chosen === undefined ? undefined : PRESETS.get(chosen);
  return days === undefined
    ? inferredWindowOf(hint, now)
    : { from: dayOf(now.getTime() - days * MS_PER_DAY), to: null, strict: true };
}

function inferredWindowOf(hint: DeepPlanDateHint | undefined, now: Date): DeepDateWindow | null {
  if (hint === undefined) {
    return null;
  }
  const event = hint.eventDate === null ? Number.NaN : Date.parse(hint.eventDate);
  if (Number.isFinite(event)) {
    return now.getTime() - event > DEEP_HISTORICAL_EVENT_DAYS * MS_PER_DAY
      ? null
      : {
          from: dayOf(Math.min(event, now.getTime()) - DEEP_EVENT_LEAD_DAYS * MS_PER_DAY),
          to: null,
          strict: false,
        };
  }
  return hint.recency === 'all'
    ? null
    : {
        from: dayOf(now.getTime() - DEEP_DATE_SCOPE_DAYS[hint.recency] * MS_PER_DAY),
        to: null,
        strict: false,
      };
}

/** A page with no date is kept: an unknown date is not proof it is outside. */
export function isOutsideWindow(publishedAt: Date | null, window: DeepDateWindow | null): boolean {
  if (window === null || !window.strict || publishedAt === null) {
    return false;
  }
  const day = publishedAt.toISOString().slice(0, 10);
  return (window.from !== null && day < window.from) || (window.to !== null && day > window.to);
}
