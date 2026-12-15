import {
  HighlightFailureSide,
  highlightFailureSideOf,
  type HighlightJobFailedPayload,
  type HighlightJobFinishedPayload,
  type HighlightNotificationParams,
  HighlightJobStatus as HighlightWireJobStatus,
  UserNotificationKind,
  type UserNotificationRequestedPayload,
} from '@claw/shared-types';

import { HighlightClipStatus, HighlightJobStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_FAILURE_REASONS_MAX } from '../../contracts/constants/highlight-failure-reasons.constants';
import { parseHighlightFailureReasons } from '../../contracts/schemas/highlight-failure-reasons.schema';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import {
  HIGHLIGHT_JOB_LINK_PREFIX,
  HIGHLIGHT_NOTIFICATION_KEY_PREFIX,
  HIGHLIGHT_NOTIFICATION_KEY_SUFFIX,
  HIGHLIGHT_UNKNOWN_FAILURE_CODE,
} from '../constants/highlight-finalize.constants';
import type { HighlightPendingFinishedJob } from '../types/highlight-outbox.types';

function clipsIn(job: HighlightPendingFinishedJob, status: HighlightClipStatus): number {
  return job.clips.filter((clip) => clip.status === status).length;
}

/** True for a job that ended with clips: only then are its auto-uploads queued. */
export function highlightJobDelivered(job: HighlightPendingFinishedJob): boolean {
  return (
    job.status === HighlightJobStatus.COMPLETED ||
    job.status === HighlightJobStatus.COMPLETED_PARTIAL
  );
}

/** Ids, status and counts only: never a URL, a title or any text. */
export function toHighlightFinishedPayload(
  job: HighlightPendingFinishedJob,
  now: Date,
): HighlightJobFinishedPayload {
  return {
    jobId: job.id,
    userId: job.userId,
    status: toEnumMember(HighlightWireJobStatus, job.status) ?? HighlightWireJobStatus.FAILED,
    clipsRequested: job.clipCount,
    clipsReady: clipsIn(job, HighlightClipStatus.READY),
    clipsFailed: clipsIn(job, HighlightClipStatus.FAILED),
    startedAt: job.startedAt?.toISOString() ?? null,
    finishedAt: (job.finishedAt ?? now).toISOString(),
    timestamp: now.toISOString(),
  };
}

/**
 * READY for a job with clips, FAILED only for a job that ended FAILED, nothing for a cancel, and
 * no "ready" once the download time is over (a delivery retried too long: there is nothing left to
 * download). The notification carries a count, the deadline and no text; auth keeps
 * (user, dedupeKey) unique, so a redelivery notifies once.
 */
export function toHighlightFinishedNotification(
  job: HighlightPendingFinishedJob,
  now: Date,
): UserNotificationRequestedPayload | null {
  const failed = job.status === HighlightJobStatus.FAILED;
  if (!failed && (!highlightJobDelivered(job) || isHighlightResultsExpired(job, now))) return null;
  const params: HighlightNotificationParams = failed
    ? { readyCount: '0' }
    : {
        readyCount: String(clipsIn(job, HighlightClipStatus.READY)),
        ...(job.clipsExpireAt === null ? {} : { availableUntil: job.clipsExpireAt.toISOString() }),
      };
  return {
    dedupeKey: `${HIGHLIGHT_NOTIFICATION_KEY_PREFIX}${job.id}${HIGHLIGHT_NOTIFICATION_KEY_SUFFIX}`,
    userId: job.userId,
    kind: failed ? UserNotificationKind.HIGHLIGHTS_FAILED : UserNotificationKind.HIGHLIGHTS_READY,
    link: `${HIGHLIGHT_JOB_LINK_PREFIX}${job.id}`,
    params: { ...params },
  };
}

/**
 * The `highlight.job_failed` event for a job that ended FAILED on the SYSTEM side, or null for any
 * other end and for a USER-side code (their plan, credit, limit or own video: nothing for us to fix).
 * Codes, counts and the picks' provider and model names only: never a prompt, URL, text or key.
 */
export function toHighlightFailedPayload(
  job: HighlightPendingFinishedJob,
  now: Date,
): HighlightJobFailedPayload | null {
  if (job.status !== HighlightJobStatus.FAILED) return null;
  const failureCode = job.failureCode ?? HIGHLIGHT_UNKNOWN_FAILURE_CODE;
  const side = highlightFailureSideOf(failureCode);
  if (side !== HighlightFailureSide.SYSTEM) return null;
  const failureReasons = parseHighlightFailureReasons(job.failureReasons).slice(
    0,
    HIGHLIGHT_FAILURE_REASONS_MAX,
  );
  return {
    jobId: job.id,
    userId: job.userId,
    failureCode,
    side,
    stage: failureReasons[0]?.stage ?? null,
    planSlug: job.planSlug,
    failureReasons,
    failedAt: (job.finishedAt ?? now).toISOString(),
  };
}
