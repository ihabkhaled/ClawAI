import type { z } from 'zod';

import type { Prisma } from '../../../../generated/prisma';
import type { HIGHLIGHT_ADMIN_JOB_SELECT } from '../constants/highlight-admin.constants';
import type {
  highlightPolicyRollbackBodySchema,
  highlightPolicyUpdateBodySchema,
} from '../dto/highlight-admin.dto';

export type HighlightPolicyUpdateBody = z.infer<typeof highlightPolicyUpdateBodySchema>;
export type HighlightPolicyRollbackBody = z.infer<typeof highlightPolicyRollbackBodySchema>;

export type HighlightAdminJobRow = Prisma.HighlightJobGetPayload<{
  select: typeof HIGHLIGHT_ADMIN_JOB_SELECT;
}>;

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
};
