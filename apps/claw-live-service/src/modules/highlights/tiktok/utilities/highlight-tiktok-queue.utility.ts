import { randomUUID } from 'node:crypto';

import { HighlightErrorCode, HighlightVisibility } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import {
  HIGHLIGHT_SCHEDULE_MS_PER_DAY,
  HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
} from '../../youtube/constants/highlight-youtube-upload.constants';
import {
  highlightScheduleRefusal,
  highlightScheduleTimes,
} from '../../youtube/utilities/highlight-publish-schedule.utility';
import type {
  HighlightTiktokLimitValues,
  HighlightTiktokNewPost,
  HighlightTiktokQueueRequest,
  HighlightTiktokTarget,
} from '../types/highlight-tiktok.types';

/** One post per finished file and TikTok account, for as long as it waits or is out there. */
export function highlightTiktokActiveKey(target: HighlightTiktokTarget, openId: string): string {
  return `${target.renditionId}:${openId}`;
}

/**
 * The asked times of a request, or a refusal. `lastPendingMs` is the account's latest waiting post
 * (0 when none): the first new one is at most the maximum gap after it, or after now.
 */
export function requestedHighlightTiktokTimes(
  { command, targets }: HighlightTiktokQueueRequest,
  limits: HighlightTiktokLimitValues,
  lastPendingMs: number,
  now: Date,
): Date[] {
  const { schedule } = command.body;
  const times = highlightScheduleTimes(
    schedule,
    targets.map((target) => target.clipId),
  );
  const refusal = highlightScheduleRefusal({
    schedule,
    // TikTok has no scheduler: ClawAI sends at the time, whatever the privacy.
    visibility: HighlightVisibility.PUBLIC,
    times,
    limits: {
      maxGapMinutes: limits.maxGapMinutes,
      minLeadMinutes: -limits.lateGraceMinutes,
      lateLeadMinutes: 0,
      maxDaysAhead:
        (limits.maxHoldHours * 60 * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE) /
        HIGHLIGHT_SCHEDULE_MS_PER_DAY,
    },
    now,
  });
  if (refusal !== null) throw new HighlightError(refusal);
  const earliest = Math.min(...times.map((time) => time.getTime()));
  const latestAllowed =
    Math.max(now.getTime(), lastPendingMs) +
    limits.maxGapMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
  if (earliest > latestAllowed) {
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE);
  }
  return times;
}

/** The rows of a request, at the asked times; the planner may still move them. */
export function newHighlightTiktokPosts(
  request: HighlightTiktokQueueRequest,
  times: readonly Date[],
  limits: HighlightTiktokLimitValues,
  now: Date,
): HighlightTiktokNewPost[] {
  const { command, account, targets, key, requestHash } = request;
  const { body, userId, jobId } = command;
  const holdUntil = new Date(
    now.getTime() + limits.maxHoldHours * 60 * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
  );
  return targets.map((target, index) => ({
    id: randomUUID(),
    jobId,
    clipId: target.clipId,
    renditionId: target.renditionId,
    assetId: target.assetId,
    aspect: body.aspect,
    accountId: account.id,
    userId,
    openId: account.openId,
    activeKey: highlightTiktokActiveKey(target, account.openId),
    idempotencyKey: key,
    requestHash,
    title: target.title,
    privacyLevel: body.privacyLevel,
    allowComment: body.allowComment,
    allowDuet: body.allowDuet,
    allowStitch: body.allowStitch,
    yourBrand: body.yourBrand,
    brandedContent: body.brandedContent,
    consentVersion: body.consentVersion,
    consentedAt: now,
    durationMs: target.durationMs,
    publishAt: times.at(index) ?? now,
    holdUntil,
    heldBytes: BigInt(target.bytes),
  }));
}
