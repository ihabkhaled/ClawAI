import {
  DEEP_RESEARCH_CANCELLABLE_STATUSES,
  DEEP_RESEARCH_DEFAULT_PAGE_SIZE,
  DEEP_RESEARCH_EMPTY_FILTERS,
  DEEP_RESEARCH_LIVE_STATUSES,
  DEEP_RESEARCH_PAGE_SIZES,
  DEEP_RESEARCH_POLL_MAX_AGE_MS,
  DEEP_RESEARCH_SEARCH_MAX,
  DEEP_RESEARCH_SORTS,
  DEEP_RESEARCH_STATUS_LABEL_KEYS,
  DEEP_RESEARCH_URL_FILTERS,
} from '@/constants/deep-research-jobs.constants';
import type {
  DeepResearchJobSourceType,
  DeepResearchListSort,
} from '@/enums/deep-research-jobs.enum';
import { DeepResearchJobStatus } from '@/enums/deep-research.enum';
import type {
  DeepResearchJobSourceView,
  DeepResearchListFilters,
  DeepResearchListQuery,
  DeepResearchSourceGroup,
} from '@/types/deep-research-jobs.types';
import type { DeepResearchJob } from '@/types/deep-research.types';
import { readPage, readPositiveInt, readSortOrder } from '@/utilities/observability-url.utility';

export const isLiveDeepJob = (job: Pick<DeepResearchJob, 'status'>): boolean =>
  DEEP_RESEARCH_LIVE_STATUSES.has(job.status);

/**
 * What stands where the report will be. "No report was written" is true only of a finished job: a
 * queued or running one showed it too (2026-12-30).
 */
export function deepJobEmptyReportKey(status: DeepResearchJobStatus): string {
  if (status === DeepResearchJobStatus.WRITING) {
    return 'deepResearchJobs.detail.writing';
  }
  return DEEP_RESEARCH_LIVE_STATUSES.has(status)
    ? DEEP_RESEARCH_STATUS_LABEL_KEYS[status]
    : 'deepResearchJobs.detail.noReport';
}

export const isCancellableDeepJob = (job: Pick<DeepResearchJob, 'status'>): boolean =>
  DEEP_RESEARCH_CANCELLABLE_STATUSES.has(job.status);

/** Still worth asking about: live, and started within the day every job ends in. */
export const isPollableDeepJob = (job: DeepResearchJob, now: number): boolean =>
  isLiveDeepJob(job) && now - Date.parse(job.createdAt) < DEEP_RESEARCH_POLL_MAX_AGE_MS;

/** The list is asked again only while a row on screen could still change. */
export const shouldPollDeepJobs = (jobs: readonly DeepResearchJob[], now: number): boolean =>
  jobs.some((job) => isPollableDeepJob(job, now));

/** The time a job worked, in milliseconds. */
export const deepJobDurationMs = (job: Pick<DeepResearchJob, 'activeSeconds'>): number =>
  job.activeSeconds * 1000;

/** Search text as the box may send it: trimmed, capped. */
export const clampDeepSearch = (text: string): string =>
  text.trim().slice(0, DEEP_RESEARCH_SEARCH_MAX);

/** The URL's search parameters, read into the table's query. Anything unknown falls back. */
export function deepListQueryFrom(param: (name: string) => string): DeepResearchListQuery {
  const rawSort = param('sort');
  const sort = DEEP_RESEARCH_SORTS.has(rawSort) ? (rawSort as DeepResearchListSort) : '';
  const filters = Object.fromEntries(
    DEEP_RESEARCH_URL_FILTERS.map((name) => [name, param(name)]),
  ) as DeepResearchListFilters;
  return {
    ...filters,
    page: readPage(param('page')),
    limit: readPositiveInt(
      param('limit'),
      DEEP_RESEARCH_DEFAULT_PAGE_SIZE,
      DEEP_RESEARCH_PAGE_SIZES,
    ),
    sort,
    order: readSortOrder(param('order'), 'desc'),
    q: clampDeepSearch(param('q')),
  };
}

/** True when any filter (not the search, sort or page) is set. */
export const hasDeepListFilters = (query: DeepResearchListQuery): boolean =>
  DEEP_RESEARCH_URL_FILTERS.some((name) => query[name] !== DEEP_RESEARCH_EMPTY_FILTERS[name]);

/** The request's query string values: only what was set, nothing empty. */
export function deepListRequestParams(query: DeepResearchListQuery): Record<string, string> {
  const params: Record<string, string> = {
    page: String(query.page),
    limit: String(query.limit),
    order: query.order,
  };
  if (query.sort !== '') {
    params['sort'] = query.sort;
  }
  if (query.q !== '') {
    params['q'] = query.q;
  }
  for (const name of DEEP_RESEARCH_URL_FILTERS) {
    const value = query[name];
    if (value !== '') {
      params[name] = name === 'from' || name === 'to' ? dayBoundary(name, value) : value;
    }
  }
  return params;
}

/** A date from the date box becomes the start or the end of that day. */
function dayBoundary(name: 'from' | 'to', value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value)
    ? `${value}T${name === 'from' ? '00:00:00.000' : '23:59:59.999'}Z`
    : value;
}

/** Sources grouped by type, then by language; both keep the order the server gave. */
export function groupDeepSources(
  sources: readonly DeepResearchJobSourceView[],
): DeepResearchSourceGroup[] {
  const byType = new Map<DeepResearchJobSourceType, DeepResearchSourceGroup>();
  for (const source of sources) {
    const group = byType.get(source.sourceType) ?? { type: source.sourceType, languages: [] };
    byType.set(source.sourceType, group);
    const slot = group.languages.find((entry) => entry.language === source.language);
    if (slot === undefined) {
      group.languages.push({ language: source.language, sources: [source] });
    } else {
      slot.sources.push(source);
    }
  }
  return [...byType.values()];
}

/** Pages that were tried and gave no text. A link nobody tried was not refused to anyone. */
export const deepSourcesNotOpened = (
  sources: readonly DeepResearchJobSourceView[],
): DeepResearchJobSourceView[] =>
  sources.filter((source) => !source.read && source.failureCode !== null);

/** Every other source: read, or found and never tried (shown with how it is known, the search snippet). */
export const deepSourcesListed = (
  sources: readonly DeepResearchJobSourceView[],
): DeepResearchJobSourceView[] =>
  sources.filter((source) => source.read || source.failureCode === null);
