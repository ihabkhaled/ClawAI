import { DeepDashboardJobStatus } from '@/enums/deep-research-dashboard.enum';
import type { DeepDashboardJobFilters } from '@/types/deep-research-dashboard.types';

/** The windows the overview offers (the server allow-list). */
export const DEEP_DASHBOARD_WINDOWS: readonly number[] = [1, 7, 14, 30];
// invariant(wire): mirrors the server default of the dashboard window query; the server allow-list is the authority
export const DEEP_DASHBOARD_DEFAULT_WINDOW = 7;

/** Page sizes of the all-users table (the server allow-list). */
export const DEEP_DASHBOARD_PAGE_SIZES: readonly number[] = [10, 25, 50, 100];
// invariant(wire): mirrors the server default page size; the server allow-list is the authority
export const DEEP_DASHBOARD_DEFAULT_PAGE_SIZE = 25;

export const DEEP_DASHBOARD_EMPTY_FILTERS: DeepDashboardJobFilters = {
  q: '',
  status: null,
  plan: '',
  from: '',
  to: '',
};

export const DEEP_DASHBOARD_STATUS_KEYS: Readonly<Record<DeepDashboardJobStatus, string>> = {
  [DeepDashboardJobStatus.QUEUED]: 'deepResearchDashboard.status.queued',
  [DeepDashboardJobStatus.RUNNING]: 'deepResearchDashboard.status.running',
  [DeepDashboardJobStatus.WRITING]: 'deepResearchDashboard.status.writing',
  [DeepDashboardJobStatus.COMPLETED]: 'deepResearchDashboard.status.completed',
  [DeepDashboardJobStatus.COMPLETED_PARTIAL]: 'deepResearchDashboard.status.partial',
  [DeepDashboardJobStatus.CANCELLED]: 'deepResearchDashboard.status.cancelled',
  [DeepDashboardJobStatus.FAILED]: 'deepResearchDashboard.status.failed',
};

/** Failure codes and read routes the server names; an unknown code is shown as it is. */
export const DEEP_DASHBOARD_FAILURE_KEYS: Readonly<Record<string, string>> = {
  ROBOTS: 'deepResearchDashboard.failures.robots',
  DOMAIN_BLOCKED: 'deepResearchDashboard.failures.domainBlocked',
  TIMEOUT: 'deepResearchDashboard.failures.timeout',
  HTTP_ERROR: 'deepResearchDashboard.failures.httpError',
  THIN: 'deepResearchDashboard.failures.thin',
  NOT_READABLE: 'deepResearchDashboard.failures.notReadable',
  ALLOWANCE: 'deepResearchDashboard.failures.allowance',
  OTHER: 'deepResearchDashboard.failures.other',
};

export const DEEP_DASHBOARD_ROUTE_KEYS: Readonly<Record<string, string>> = {
  LIVE: 'deepResearchDashboard.routes.live',
  FEED: 'deepResearchDashboard.routes.feed',
  API: 'deepResearchDashboard.routes.api',
  VENDOR: 'deepResearchDashboard.routes.vendor',
  ARCHIVE: 'deepResearchDashboard.routes.archive',
  SNIPPET: 'deepResearchDashboard.routes.snippet',
};

export const DEEP_DASHBOARD_ORIGIN_KEYS: Readonly<Record<string, string>> = {
  PAGE: 'deepResearchDashboard.origin.page',
  CHAT: 'deepResearchDashboard.origin.chat',
};

export const DEEP_DASHBOARD_BILLING_KEYS: Readonly<Record<string, string>> = {
  INCLUDED: 'deepResearchDashboard.billing.included',
  PAID: 'deepResearchDashboard.billing.paid',
  EXEMPT: 'deepResearchDashboard.billing.exempt',
};

export const DEEP_DASHBOARD_STATUS_ORDER: readonly DeepDashboardJobStatus[] =
  Object.values(DeepDashboardJobStatus);

/** The select value of "no status filter". */
export const DEEP_DASHBOARD_ALL_STATUSES = 'all';
