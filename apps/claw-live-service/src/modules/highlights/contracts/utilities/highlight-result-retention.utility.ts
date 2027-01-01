// The one rule for how long results live (ADR-249). Every read, link, edit and upload asks here, so
// they refuse at the same moment, whether or not the wipe has run yet.

import type { HighlightPolicySettings } from '@claw/shared-types';
import { and, type ModelAccessor, or } from '@prisma/orm-postgres/orm-client';

import type { Contract } from '../../../../generated/prisma';
import {
  HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS,
  HIGHLIGHT_MS_PER_HOUR,
} from '../constants/highlight-policy.constants';
import type { HighlightResultsDeadline } from '../types/highlight-result-retention.types';

export function highlightResultRetentionHours(config: HighlightPolicySettings | null): number {
  return config?.resultRetentionHours ?? HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS;
}

export function highlightResultsExpireAt(finishedAt: Date, hours: number): Date {
  return new Date(finishedAt.getTime() + hours * HIGHLIGHT_MS_PER_HOUR);
}

/** True from the deadline itself on, and for good once the results were wiped. */
export function isHighlightResultsExpired(job: HighlightResultsDeadline, now: Date): boolean {
  const isPastDeadline =
    job.clipsExpireAt instanceof Date && job.clipsExpireAt.getTime() <= now.getTime();
  return job.resultsWipedAt instanceof Date || isPastDeadline;
}

/** The same rule as a database filter: jobs whose results may still be read at `now`. */
export function highlightLiveResultsCondition(now: Date) {
  return (job: ModelAccessor<Contract, 'HighlightJob'>) =>
    and(job.resultsWipedAt.isNull(), or(job.clipsExpireAt.isNull(), job.clipsExpireAt.gt(now)));
}
