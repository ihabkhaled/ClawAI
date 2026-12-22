import { createHash } from 'node:crypto';

import {
  HighlightErrorCode,
  type HighlightPolicySettings,
  type HighlightPublishSchedule,
  HighlightVisibility,
} from '@claw/shared-types';

import {
  HIGHLIGHT_DEFAULT_SCHEDULE_LATE_LEAD_MINUTES,
  HIGHLIGHT_DEFAULT_SCHEDULE_MAX_DAYS_AHEAD,
  HIGHLIGHT_DEFAULT_SCHEDULE_MAX_GAP_MINUTES,
  HIGHLIGHT_DEFAULT_SCHEDULE_MIN_LEAD_MINUTES,
} from '../../contracts/constants/highlight-policy.constants';
import {
  HIGHLIGHT_SCHEDULE_MS_PER_DAY,
  HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
} from '../constants/highlight-youtube-upload.constants';
import type {
  HighlightScheduleCheck,
  HighlightScheduleLimits,
} from '../types/highlight-publish-schedule.types';

export function highlightScheduleLimits(policy: HighlightPolicySettings): HighlightScheduleLimits {
  const minLeadMinutes =
    policy.youtubeScheduleMinLeadMinutes ?? HIGHLIGHT_DEFAULT_SCHEDULE_MIN_LEAD_MINUTES;
  const lateLead =
    policy.youtubeScheduleLateLeadMinutes ?? HIGHLIGHT_DEFAULT_SCHEDULE_LATE_LEAD_MINUTES;
  return {
    maxGapMinutes:
      policy.youtubeScheduleMaxGapMinutes ?? HIGHLIGHT_DEFAULT_SCHEDULE_MAX_GAP_MINUTES,
    minLeadMinutes,
    // Never above the lead: a time just accepted would otherwise count as late at once.
    lateLeadMinutes: Math.min(lateLead, minLeadMinutes),
    maxDaysAhead: policy.youtubeScheduleMaxDaysAhead ?? HIGHLIGHT_DEFAULT_SCHEDULE_MAX_DAYS_AHEAD,
  };
}

/** Each clip's time: its override, else `startAt + index * gapMinutes`, in the order given. */
export function highlightScheduleTimes(
  schedule: HighlightPublishSchedule,
  clipIds: readonly string[],
): Date[] {
  const own = new Map(
    (schedule.times ?? []).map((time) => [time.clipId, Date.parse(time.publishAt)]),
  );
  const start = Date.parse(schedule.startAt);
  const gap = schedule.gapMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
  return clipIds.map((clipId, index) => new Date(own.get(clipId) ?? start + index * gap));
}

function gapRefusal(
  sorted: readonly number[],
  limits: HighlightScheduleLimits,
): HighlightErrorCode | null {
  const gaps = sorted.slice(1).map((time, index) => time - (sorted.at(index) ?? time));
  if (gaps.some((gap) => gap > limits.maxGapMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE)) {
    return HighlightErrorCode.HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE;
  }
  return gaps.some((gap) => gap < HIGHLIGHT_SCHEDULE_MS_PER_MINUTE)
    ? HighlightErrorCode.HIGHLIGHT_SCHEDULE_GAP_TOO_SMALL
    : null;
}

/** The first rule the schedule breaks, or null. One broken time refuses the whole request. */
export function highlightScheduleRefusal(check: HighlightScheduleCheck): HighlightErrorCode | null {
  const { schedule, visibility, times, limits, now } = check;
  if (visibility !== HighlightVisibility.PUBLIC) {
    return HighlightErrorCode.HIGHLIGHT_SCHEDULE_NEEDS_PUBLIC;
  }
  if (schedule.gapMinutes > limits.maxGapMinutes) {
    return HighlightErrorCode.HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE;
  }
  const sorted = times.map((time) => time.getTime()).sort((left, right) => left - right);
  const earliest = sorted.at(0) ?? Date.parse(schedule.startAt);
  if (earliest < now.getTime() + limits.minLeadMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE) {
    return HighlightErrorCode.HIGHLIGHT_SCHEDULE_IN_PAST;
  }
  const horizon = now.getTime() + limits.maxDaysAhead * HIGHLIGHT_SCHEDULE_MS_PER_DAY;
  return Math.max(earliest, Date.parse(schedule.startAt)) > horizon
    ? HighlightErrorCode.HIGHLIGHT_SCHEDULE_TOO_FAR
    : gapRefusal(sorted, limits);
}

/**
 * The requested schedule as one fixed string: the same instants written differently give the same
 * value, any other schedule another. Null for an unscheduled request.
 */
export function highlightScheduleHash(
  schedule: HighlightPublishSchedule | undefined,
): string | null {
  if (schedule === undefined) return null;
  const times = [...(schedule.times ?? [])]
    .map((time): [string, number] => [time.clipId, Date.parse(time.publishAt)])
    .sort(([left], [right]) => left.localeCompare(right));
  const text = JSON.stringify([Date.parse(schedule.startAt), schedule.gapMinutes, times]);
  return createHash('sha256').update(text).digest('hex');
}

/** Passed, or so near that YouTube would publish it at once or before the upload ends. */
export function isHighlightPublishLate(
  publishAt: Date,
  limits: HighlightScheduleLimits,
  now: Date,
): boolean {
  return (
    publishAt.getTime() < now.getTime() + limits.lateLeadMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE
  );
}

/**
 * The new time of a late upload: the gap after the latest scheduled time of the channel, and never
 * sooner than the lead from now. A backlog therefore comes out one gap apart, never at once.
 */
export function highlightMovedPublishAt(
  latest: Date | null,
  gapMinutes: number,
  limits: HighlightScheduleLimits,
  now: Date,
): Date {
  const soonest = now.getTime() + limits.minLeadMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
  const gap = Math.min(gapMinutes, limits.maxGapMinutes) * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
  const after = latest === null ? soonest : latest.getTime() + gap;
  return new Date(Math.max(soonest, after));
}

/**
 * YouTube reports a scheduled video as private until its time. That is not the user's choice being
 * overruled, so it is not recorded; a private video after its time is.
 */
export function highlightKeptVisibility(
  publishAt: Date | null,
  reported: HighlightVisibility | null,
  now: Date,
): HighlightVisibility | null {
  const waiting = publishAt !== null && publishAt.getTime() > now.getTime();
  return waiting && reported === HighlightVisibility.PRIVATE ? null : reported;
}
