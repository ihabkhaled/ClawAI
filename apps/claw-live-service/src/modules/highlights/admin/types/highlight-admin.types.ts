import type { HighlightAdminUserUsage } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightJob } from '../../../../generated/prisma';
import type { HighlightJobCondition } from '../../contracts/types/highlight-result-retention.types';
import type { HIGHLIGHT_ADMIN_JOB_SELECT } from '../constants/highlight-admin.constants';
import type {
  highlightPolicyRollbackBodySchema,
  highlightPolicyUpdateBodySchema,
} from '../dto/highlight-admin.dto';

export type HighlightPolicyUpdateBody = z.infer<typeof highlightPolicyUpdateBodySchema>;
export type HighlightPolicyRollbackBody = z.infer<typeof highlightPolicyRollbackBodySchema>;

export type HighlightAdminJobRow = Pick<HighlightJob, (typeof HIGHLIGHT_ADMIN_JOB_SELECT)[number]>;

export type HighlightAdminJobCondition = HighlightJobCondition;

export type HighlightAdminWindows = {
  /** Midnight UTC of today. */
  utcDayStart: Date;
  last24Hours: Date;
  /** The Pacific day of the YouTube quota. */
  quotaDay: string;
};

export type HighlightAdminCounts = {
  activeJobs: number;
  queuedJobs: number;
  jobsLast24Hours: number;
  failedLast24Hours: number;
  storedBytes: bigint;
  youtubeInsertsToday: number;
  providerCostTodayMicroUsd: bigint;
  freeProviderCostTodayMicroUsd: bigint;
};

/** What the database holds about one user's use of Highlight Studio. */
export type HighlightAdminUserCounts = {
  jobsLast24Hours: number;
  activeJobs: number;
  storedClipBytes: bigint;
  platformCostThisMonthMicroUsd: bigint;
  recentJobs: HighlightAdminJobRow[];
};

/** The plan half of the per-user view; every field is null when the plan is unknown. */
export type HighlightAdminUserPlan = Pick<
  HighlightAdminUserUsage,
  'planKnown' | 'planSlug' | 'accessAllowed' | 'reason' | 'limits'
>;
