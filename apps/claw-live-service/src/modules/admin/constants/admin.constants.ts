import { LiveRunStatus } from '../../../generated/prisma';
import type { AdminUserPlanFacts } from '../types/admin-user-usage.types';

/** What the per-user view says while the account service cannot be asked. */
export const ADMIN_UNKNOWN_PLAN: AdminUserPlanFacts = {
  planKnown: false,
  planSlug: null,
  accessAllowed: null,
  reason: null,
  limits: null,
};

/** Runs that count as live: they hold a worker or are about to. */
export const LIVE_RUN_STATUSES: LiveRunStatus[] = [
  LiveRunStatus.PENDING,
  LiveRunStatus.ACTIVE,
  LiveRunStatus.DELAYED,
  LiveRunStatus.STOPPING,
];

/** Statuses an emergency stop moves to STOPPING. */
export const STOPPABLE_RUN_STATUSES: LiveRunStatus[] = [
  LiveRunStatus.PENDING,
  LiveRunStatus.ACTIVE,
  LiveRunStatus.DELAYED,
];

export const OVERVIEW_ACTIVE_RUNS_LIMIT = 200;
/** Months of one user's usage the administrator sees. */
export const ADMIN_USER_USAGE_MONTHS = 12;
/** A user id as this platform issues them; nothing else reaches a query or auth-service. */
export const ADMIN_USER_ID_PATTERN = /^[\w-]{1,64}$/u;
export const SECONDS_PER_HOUR = 3600;
export const DAYS_PER_MONTH = 30;
export const MS_PER_DAY = 86_400_000;
export const STAGE_STT = 'STT';
export const STAGE_SUMMARY = 'SUMMARY';
export const STAGE_TRANSLATION = 'TRANSLATION';
export const STAGE_VISION = 'VISION';
