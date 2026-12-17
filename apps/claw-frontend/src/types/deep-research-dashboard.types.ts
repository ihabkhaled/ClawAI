import type { DeepDashboardJobStatus } from '@/enums/deep-research-dashboard.enum';
import type { DeepResearchAvailability } from '@/enums/deep-research.enum';
import type { TranslateFunction } from '@/types/i18n.types';

export type DeepDashboardRatio = number | null;
export type DeepDashboardCount = { code: string; count: number };

export type DeepDashboardOverview = {
  windowDays: number;
  from: string;
  generatedAt: string;
  switches: {
    enabled: boolean;
    /** Off, Admins only or Everyone. Absent from an older server: `enabled` is then all there is. */
    availability?: DeepResearchAvailability;
    platformJobsPerDay: number;
    jobsToday: number;
    platformMonthlyBudgetMicroUsd: number | null;
    monthCostMicroUsd: number;
  };
  queue: {
    queued: number;
    running: number;
    writing: number;
    oldestQueuedWaitSeconds: number | null;
  };
  jobs: {
    total: number;
    byStatus: Record<DeepDashboardJobStatus, number>;
    byPlan: {
      planSlug: string | null;
      total: number;
      byStatus: Record<DeepDashboardJobStatus, number>;
    }[];
    partialShare: DeepDashboardRatio;
    failedShare: DeepDashboardRatio;
  };
  measures: {
    k1PageSuccess: DeepDashboardRatio;
    k2SearchSuccess: DeepDashboardRatio;
    k3JobSuccess: DeepDashboardRatio;
    pagesAttempted: number;
    pagesRead: number;
    pagesReplaced: number;
    pagesBlocked: number;
    searchesSent: number;
    searchesAnswered: number;
  };
  failedSources: DeepDashboardCount[];
  readRoutes: DeepDashboardCount[];
  spend: {
    vendorToday: { spentMicroUsd: number; capMicroUsd: number | null; source: string };
    windowCostMicroUsd: number;
    windowVendorCostMicroUsd: number;
  };
  refunds: { jobs: number; paidJobs: number; paidValueMicroUsd: number };
};

export type DeepDashboardJobRow = {
  id: string;
  userId: string;
  status: DeepDashboardJobStatus;
  stopReason: string | null;
  planSlug: string | null;
  origin: string;
  size: string;
  billing: string;
  language: string | null;
  pagesAttempted: number;
  pagesRead: number;
  sourcesFound: number;
  activeMs: number;
  costMicroUsd: number;
  vendorCostMicroUsd: number;
  priceMicroUsd: number;
  removedByOwner: boolean;
  createdAt: string;
  finishedAt: string | null;
};

export type DeepDashboardJobsPage = {
  data: DeepDashboardJobRow[];
  meta: { total: number; page: number; limit: number; totalPages: number };
};

/** The filters of the all-users table as the admin typed them; empty text means "not set". */
export type DeepDashboardJobFilters = {
  q: string;
  status: DeepDashboardJobStatus | null;
  plan: string;
  from: string;
  to: string;
};

export type UseDeepDashboardResult = {
  t: TranslateFunction;
  locale: string;
  days: number;
  setDays: (days: number) => void;
  overview: DeepDashboardOverview | null;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type UseDeepDashboardJobsResult = {
  t: TranslateFunction;
  locale: string;
  rows: DeepDashboardJobRow[];
  meta: DeepDashboardJobsPage['meta'] | null;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  retry: () => void;
  draft: DeepDashboardJobFilters;
  setDraft: (next: DeepDashboardJobFilters) => void;
  apply: () => void;
  reset: () => void;
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
};

export type DeepDashboardSectionProps = {
  overview: DeepDashboardOverview;
  t: TranslateFunction;
  locale: string;
};

export type DeepDashboardStatProps = { label: string; value: string; hint?: string };

export type DeepDashboardCountListProps = {
  title: string;
  rows: DeepDashboardCount[];
  label: (code: string) => string;
  empty: string;
};
