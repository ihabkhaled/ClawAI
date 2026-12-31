import {
  DeepResearchJobBilling,
  DeepResearchJobOrigin,
  DeepResearchJobOwnership,
  DeepResearchJobReadRoute,
  DeepResearchJobSourceType,
  DeepResearchListSort,
  DeepResearchReportFilter,
} from '@/enums/deep-research-jobs.enum';
import { DeepResearchJobStatus, DeepResearchRefusal } from '@/enums/deep-research.enum';
import type { DeepResearchListFilters } from '@/types/deep-research-jobs.types';

/** Page sizes of this table. The server accepts exactly these (CONTRACTS section 4). */
export const DEEP_RESEARCH_PAGE_SIZES: readonly number[] = [10, 25, 50, 100];
export const DEEP_RESEARCH_DEFAULT_PAGE_SIZE = 25;
/** invariant(wire): the longest search text the list route accepts (the server refuses longer). */
export const DEEP_RESEARCH_SEARCH_MAX = 200;
/** invariant(math): a job ends within hours (the server caps it at 180 minutes); a day plus an hour of slack, so an older listed job is never polled for. A decision deadline moves the bound later (`deepJobPollDelayMs`). */
export const DEEP_RESEARCH_POLL_MAX_AGE_MS = 25 * 60 * 60 * 1000;
/** Page-level search params the table owns. */
export const DEEP_RESEARCH_URL_FILTERS = [
  'status',
  'origin',
  'billing',
  'language',
  'from',
  'to',
  'hasReport',
] as const satisfies readonly (keyof DeepResearchListFilters)[];

export const DEEP_RESEARCH_EMPTY_FILTERS: DeepResearchListFilters = {
  status: '',
  origin: '',
  billing: '',
  language: '',
  from: '',
  to: '',
  hasReport: '',
};

/** A job a person may still cancel. */
export const DEEP_RESEARCH_CANCELLABLE_STATUSES: ReadonlySet<DeepResearchJobStatus> = new Set([
  DeepResearchJobStatus.QUEUED,
  DeepResearchJobStatus.RUNNING,
  DeepResearchJobStatus.PAUSED_OWNER,
]);

export const DEEP_RESEARCH_SORTS: ReadonlySet<string> = new Set(
  Object.values(DeepResearchListSort),
);

/** What the status filter offers: only the statuses the list route accepts. */
export const DEEP_RESEARCH_FILTER_STATUSES: readonly DeepResearchJobStatus[] = [
  DeepResearchJobStatus.QUEUED,
  DeepResearchJobStatus.RUNNING,
  DeepResearchJobStatus.WRITING,
  DeepResearchJobStatus.COMPLETED,
  DeepResearchJobStatus.COMPLETED_PARTIAL,
  DeepResearchJobStatus.CANCELLED,
  DeepResearchJobStatus.FAILED,
];

export const DEEP_RESEARCH_STATUS_LABEL_KEYS: Readonly<Record<DeepResearchJobStatus, string>> = {
  [DeepResearchJobStatus.QUEUED]: 'deepResearchJobs.status.queued',
  [DeepResearchJobStatus.RUNNING]: 'deepResearchJobs.status.running',
  [DeepResearchJobStatus.WRITING]: 'deepResearchJobs.status.writing',
  [DeepResearchJobStatus.EXTENDING]: 'deepResearchJobs.status.extending',
  [DeepResearchJobStatus.PAUSED_BUDGET]: 'deepResearchJobs.status.pausedBudget',
  [DeepResearchJobStatus.PAUSED_OWNER]: 'deepResearchJobs.status.pausedOwner',
  [DeepResearchJobStatus.WAITING_REMOTE]: 'deepResearchJobs.status.waitingRemote',
  [DeepResearchJobStatus.COMPLETED]: 'deepResearchJobs.status.completed',
  [DeepResearchJobStatus.COMPLETED_PARTIAL]: 'deepResearchJobs.status.completedPartial',
  [DeepResearchJobStatus.CANCELLED]: 'deepResearchJobs.status.cancelled',
  [DeepResearchJobStatus.FAILED]: 'deepResearchJobs.status.failed',
};

export const DEEP_RESEARCH_ORIGIN_LABEL_KEYS: Readonly<Record<DeepResearchJobOrigin, string>> = {
  [DeepResearchJobOrigin.PAGE]: 'deepResearchJobs.origin.page',
  [DeepResearchJobOrigin.CHAT]: 'deepResearchJobs.origin.chat',
};

export const DEEP_RESEARCH_BILLING_LABEL_KEYS: Readonly<Record<DeepResearchJobBilling, string>> = {
  [DeepResearchJobBilling.INCLUDED]: 'deepResearchJobs.billing.included',
  [DeepResearchJobBilling.PAID]: 'deepResearchJobs.billing.paid',
  [DeepResearchJobBilling.EXEMPT]: 'deepResearchJobs.billing.exempt',
};

export const DEEP_RESEARCH_SOURCE_TYPE_LABEL_KEYS: Readonly<
  Record<DeepResearchJobSourceType, string>
> = {
  [DeepResearchJobSourceType.NEWS]: 'deepResearchJobs.sourceType.news',
  [DeepResearchJobSourceType.AGENCY]: 'deepResearchJobs.sourceType.agency',
  [DeepResearchJobSourceType.FORUM]: 'deepResearchJobs.sourceType.forum',
  [DeepResearchJobSourceType.BLOG]: 'deepResearchJobs.sourceType.blog',
  [DeepResearchJobSourceType.SOCIAL]: 'deepResearchJobs.sourceType.social',
  [DeepResearchJobSourceType.VIDEO]: 'deepResearchJobs.sourceType.video',
  [DeepResearchJobSourceType.ACADEMIC]: 'deepResearchJobs.sourceType.academic',
  [DeepResearchJobSourceType.OFFICIAL]: 'deepResearchJobs.sourceType.official',
  [DeepResearchJobSourceType.REFERENCE]: 'deepResearchJobs.sourceType.reference',
  [DeepResearchJobSourceType.OTHER]: 'deepResearchJobs.sourceType.other',
};

export const DEEP_RESEARCH_READ_ROUTE_LABEL_KEYS: Readonly<
  Record<DeepResearchJobReadRoute, string>
> = {
  [DeepResearchJobReadRoute.LIVE]: 'deepResearchJobs.readRoute.live',
  [DeepResearchJobReadRoute.FEED]: 'deepResearchJobs.readRoute.feed',
  [DeepResearchJobReadRoute.API]: 'deepResearchJobs.readRoute.api',
  [DeepResearchJobReadRoute.VENDOR]: 'deepResearchJobs.readRoute.vendor',
  [DeepResearchJobReadRoute.ARCHIVE]: 'deepResearchJobs.readRoute.archive',
  [DeepResearchJobReadRoute.SNIPPET]: 'deepResearchJobs.readRoute.snippet',
};

export const DEEP_RESEARCH_OWNERSHIP_LABEL_KEYS: Readonly<
  Record<DeepResearchJobOwnership, string>
> = {
  [DeepResearchJobOwnership.STATE]: 'deepResearchJobs.ownership.state',
  [DeepResearchJobOwnership.MAINSTREAM]: 'deepResearchJobs.ownership.mainstream',
  [DeepResearchJobOwnership.INDEPENDENT]: 'deepResearchJobs.ownership.independent',
};

export const DEEP_RESEARCH_REPORT_FILTER_OPTIONS: ReadonlyArray<{
  value: DeepResearchReportFilter;
  labelKey: string;
}> = [
  { value: DeepResearchReportFilter.ANY, labelKey: 'deepResearchJobs.filters.reportAny' },
  { value: DeepResearchReportFilter.YES, labelKey: 'deepResearchJobs.filters.reportYes' },
  { value: DeepResearchReportFilter.NO, labelKey: 'deepResearchJobs.filters.reportNo' },
];

/** A language code the job table can filter by; the rest are typed into no box. */
export const DEEP_RESEARCH_FILTER_LANGUAGES: readonly string[] = [
  'en',
  'ar',
  'de',
  'es',
  'fa',
  'fr',
  'hi',
  'it',
  'ja',
  'pt',
  'ru',
  'th',
  'zh',
];

export const DEEP_RESEARCH_STATUS_BADGE_VARIANTS: Readonly<
  Record<DeepResearchJobStatus, 'success' | 'warning' | 'info' | 'destructive' | 'outline'>
> = {
  [DeepResearchJobStatus.QUEUED]: 'outline',
  [DeepResearchJobStatus.RUNNING]: 'info',
  [DeepResearchJobStatus.WRITING]: 'info',
  [DeepResearchJobStatus.EXTENDING]: 'info',
  [DeepResearchJobStatus.PAUSED_BUDGET]: 'warning',
  [DeepResearchJobStatus.PAUSED_OWNER]: 'outline',
  [DeepResearchJobStatus.WAITING_REMOTE]: 'info',
  [DeepResearchJobStatus.COMPLETED]: 'success',
  [DeepResearchJobStatus.COMPLETED_PARTIAL]: 'warning',
  [DeepResearchJobStatus.CANCELLED]: 'outline',
  [DeepResearchJobStatus.FAILED]: 'destructive',
};

/** Radix Select cannot hold an empty value, so "no filter" is this word. */
export const DEEP_RESEARCH_ALL_VALUE = '__all__';

export const DEEP_RESEARCH_SORT_OPTIONS: ReadonlyArray<{
  value: DeepResearchListSort;
  labelKey: string;
}> = [
  { value: DeepResearchListSort.RELEVANCE, labelKey: 'deepResearchJobs.sort.relevance' },
  { value: DeepResearchListSort.CREATED_AT, labelKey: 'deepResearchJobs.sort.createdAt' },
  { value: DeepResearchListSort.TITLE, labelKey: 'deepResearchJobs.sort.title' },
  { value: DeepResearchListSort.STATUS, labelKey: 'deepResearchJobs.sort.status' },
  { value: DeepResearchListSort.DURATION, labelKey: 'deepResearchJobs.sort.duration' },
  { value: DeepResearchListSort.SOURCES, labelKey: 'deepResearchJobs.sort.sources' },
  { value: DeepResearchListSort.ORIGIN, labelKey: 'deepResearchJobs.sort.origin' },
  { value: DeepResearchListSort.BILLING, labelKey: 'deepResearchJobs.sort.billing' },
];

/** invariant(http): the status a missing or removed job answers with. */
export const DEEP_RESEARCH_NOT_FOUND_STATUS = 404;

/** Why a job cannot start for this person, so the page and the side menu hide the feature. */
export const DEEP_RESEARCH_HIDDEN_REASONS: ReadonlySet<DeepResearchRefusal | null> = new Set([
  DeepResearchRefusal.SWITCHED_OFF,
  DeepResearchRefusal.NOT_ON_PLAN,
  DeepResearchRefusal.PLAN_UNREADABLE,
]);
