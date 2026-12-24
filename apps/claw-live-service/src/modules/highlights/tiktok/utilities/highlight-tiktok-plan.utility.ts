import {
  HIGHLIGHT_SCHEDULE_MS_PER_DAY,
  HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
} from '../../youtube/constants/highlight-youtube-upload.constants';
import type {
  HighlightTiktokPlanItem,
  HighlightTiktokPlanRules,
} from '../types/highlight-tiktok.types';

/**
 * The times of one account's waiting posts (ADR-314). `pending` is what was asked, `sent` when
 * earlier posts went out in the last 24 hours. The one rule-keeper for new, cancelled and late
 * posts:
 *
 * - a first post later than the grace time means a backlog: the whole queue moves later, so
 *   nothing comes out in a burst;
 * - no post is more than the maximum gap after the one before it (or after now);
 * - posts of one account are at least a minute apart;
 * - at most `dailyLimit` in any 24 hours: the rest go to the next day.
 *
 * A post that had to move carries the ones after it, so they keep the pace the user chose.
 */
export function planHighlightTiktokTimes(
  pending: readonly HighlightTiktokPlanItem[],
  sent: readonly Date[],
  rules: HighlightTiktokPlanRules,
  now: Date,
): Map<string, Date> {
  const queue = [...pending].sort((a, b) => a.publishAt.getTime() - b.publishAt.getTime());
  const taken = sent.map((time) => time.getTime()).sort((a, b) => a - b);
  const nowMs = now.getTime();
  const head = queue.at(0)?.publishAt.getTime() ?? nowMs;
  let shift = nowMs - head > rules.graceMs ? nowMs - head : 0;
  const planned = new Map<string, Date>();
  for (const item of queue) {
    const previous = taken.at(-1);
    const latest = Math.max(previous ?? nowMs, nowMs) + rules.maxGapMs;
    let time = Math.min(item.publishAt.getTime() + shift, latest);
    if (previous !== undefined) {
      time = Math.max(time, previous + HIGHLIGHT_SCHEDULE_MS_PER_MINUTE);
    }
    const windowStart = taken.at(-rules.dailyLimit);
    if (taken.length >= rules.dailyLimit && windowStart !== undefined) {
      time = Math.max(time, windowStart + HIGHLIGHT_SCHEDULE_MS_PER_DAY);
    }
    shift = time - item.publishAt.getTime();
    taken.push(time);
    planned.set(item.id, new Date(time));
  }
  return planned;
}
