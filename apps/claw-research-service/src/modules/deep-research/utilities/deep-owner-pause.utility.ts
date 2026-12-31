import { type CachedSettingsReader } from '@claw/shared-settings';

import { type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { deepOwnerPauseSettings } from '../../tunable-settings/settings/deep-job.settings';
import { readResearchSetting } from '../../tunable-settings/utilities/research-tunables.utility';
import { MS_PER_MINUTE } from '../constants/deep-planner.constants';
import type { DeepJobBounds } from '../types/deep-discovery.types';
import type { DeepJobPauseCheck } from '../types/deep-job-pause.types';
import type {
  DeepJobRemaining,
  DeepOwnerPauseRules,
  DeepOwnerPauseView,
} from '../types/deep-owner-pause.types';
import { DRAINABLE_STOP_REASONS, stopReasonBeforeSlice } from './deep-job-limits.utility';
import { hasAcceptedLimit } from './deep-job-pause.utility';
import { ACTIVE_JOB_STATUSES, RUNNABLE_JOB_STATUSES } from './deep-job-queries.utility';

/** The registry's owner-pause rules; a missing reader serves the defaults, which leave the pause off. */
export function readDeepOwnerPauseRules(reader?: CachedSettingsReader): DeepOwnerPauseRules {
  return {
    enabled: readResearchSetting(reader, deepOwnerPauseSettings.ownerPauseEnabled),
    maxHours: readResearchSetting(reader, deepOwnerPauseSettings.ownerPauseMaxHours),
    maxPauses: readResearchSetting(reader, deepOwnerPauseSettings.ownerPausesPerJob),
  };
}

/** A job still searching or waiting to, with nothing else already deciding how it ends. */
function isStillSearching(job: ResearchJob): boolean {
  return (
    RUNNABLE_JOB_STATUSES.includes(job.status) && !job.cancelRequested && job.finishReason === null
  );
}

/** Whether the owner may ask for a pause now. Only a job with an accepted limit has one. */
export function mayOwnerPause(job: ResearchJob, rules: DeepOwnerPauseRules, now: number): boolean {
  return (
    rules.enabled &&
    hasAcceptedLimit(job) &&
    isStillSearching(job) &&
    !job.ownerPauseRequested &&
    job.ownerPauses < rules.maxPauses &&
    job.expiresAt.getTime() > now
  );
}

/**
 * True when the worker holding the job pauses it here, between two slices. A job that would end anyway (its time, a
 * switch-off) ends instead. The money limit is left out: the job's money pause asks about it after the resume.
 */
export function pausesForOwner(job: ResearchJob, check: DeepJobPauseCheck): boolean {
  if (!job.ownerPauseRequested || job.cancelRequested || job.finishReason !== null) {
    return false;
  }
  const end = stopReasonBeforeSlice(
    job,
    check.settings,
    Date.now(),
    { ...check.bounds, maxCostMicroUsd: null },
    check.limits,
  );
  return end === null || DRAINABLE_STOP_REASONS.has(end);
}

/** Whether the owner may give the rest of this paused job a new focus. */
export function mayRedirect(job: ResearchJob, rules: DeepOwnerPauseRules): boolean {
  return rules.enabled && hasAcceptedLimit(job) && job.status === ResearchJobStatus.PAUSED_OWNER;
}

/** The most a job may still do inside the limits already accepted; a redirect never raises one. */
function remainingOf(job: ResearchJob, bounds: DeepJobBounds): DeepJobRemaining {
  const usedMinutes = Math.ceil(job.activeMs / MS_PER_MINUTE);
  return {
    searches: Math.max(0, bounds.maxQueries - job.queriesUsed),
    pages: Math.max(0, bounds.maxPages - job.pagesUsed),
    minutes: Math.max(0, bounds.maxMinutes - usedMinutes),
  };
}

/** What the job page adds for the owner pause; nothing while the feature does not concern this job. */
export function ownerPauseViewOf(
  job: ResearchJob,
  rules: DeepOwnerPauseRules,
  now: number,
  bounds: DeepJobBounds,
): DeepOwnerPauseView {
  return {
    ...(mayRedirect(job, rules) ? { redirect: remainingOf(job, bounds) } : {}),
    ...(mayOwnerPause(job, rules, now) ? { canPause: true } : {}),
    ...(job.ownerPauseRequested && isStillSearching(job) ? { pauseRequested: true } : {}),
    // A pause moved the job's end: the page keeps asking about it until then.
    ...(job.ownerPauses > 0 &&
    ACTIVE_JOB_STATUSES.includes(job.status) &&
    job.status !== ResearchJobStatus.WRITING
      ? { expiresAt: job.expiresAt.toISOString() }
      : {}),
  };
}
