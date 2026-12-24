import { HIGHLIGHT_SCHEDULE_ROUNDING_MS } from '@/constants/highlight-schedule.constants';
import { HIGHLIGHT_TIKTOK_PAST_TOLERANCE_MS } from '@/constants/highlight-tiktok.constants';
import {
  HIGHLIGHT_MS_PER_DAY,
  HIGHLIGHT_MS_PER_HOUR,
  HIGHLIGHT_MS_PER_MINUTE,
} from '@/constants/highlight.constants';
import { HighlightPublishTiming, HighlightScheduleProblem } from '@/enums/highlight.enum';
import type {
  HighlightScheduleClip,
  HighlightScheduleDraft,
} from '@/types/highlight-schedule.types';
import type {
  HighlightTiktokScheduleLimits,
  HighlightTiktokSchedulePlan,
  HighlightTiktokScheduleSlot,
} from '@/types/highlight-tiktok.types';
import {
  fromHighlightLocalInput,
  highlightGapProblem,
  highlightScheduleRequest,
  highlightScheduleSlots,
  highlightSpacingProblem,
  parseHighlightGap,
  toHighlightLocalInput,
} from '@/utilities/highlight-schedule.utility';

/** The later of now and the account's last waiting post: the 60-minute rule counts from here. */
function holdBase(latestPendingAt: string | null, now: number): number {
  const pending = latestPendingAt === null ? Number.NaN : Date.parse(latestPendingAt);
  return Number.isNaN(pending) ? now : Math.max(now, pending);
}

/**
 * The suggested first time when the user picks "Schedule": one gap after now or after the last
 * waiting post, rounded up to a tidy time and never past what the 60-minute rule allows.
 */
export function defaultHighlightTiktokStart(
  latestPendingAt: string | null,
  gapMinutes: number,
  maxGapMinutes: number,
  now: number,
): string {
  const base = holdBase(latestPendingAt, now);
  const wanted = base + Math.min(gapMinutes, maxGapMinutes) * HIGHLIGHT_MS_PER_MINUTE;
  const rounded =
    Math.ceil(wanted / HIGHLIGHT_SCHEDULE_ROUNDING_MS) * HIGHLIGHT_SCHEDULE_ROUNDING_MS;
  return toHighlightLocalInput(Math.min(rounded, base + maxGapMinutes * HIGHLIGHT_MS_PER_MINUTE));
}

/**
 * TikTok takes a limited number of posts per account in 24 hours; the server moves the rest to the
 * next day at the same pace. This marks which ones, counting in time order.
 */
function withRollOver(
  slots: ReturnType<typeof highlightScheduleSlots>,
  limits: HighlightTiktokScheduleLimits,
): HighlightTiktokScheduleSlot[] {
  const room = Math.max(0, limits.dailyPostLimit - limits.usedToday);
  const order = slots.map((slot) => slot.at).toSorted((first, second) => first - second);
  return slots.map((slot): HighlightTiktokScheduleSlot => {
    const place = order.indexOf(slot.at);
    if (Number.isNaN(slot.at) || place < room) {
      return { ...slot, rolledAt: null };
    }
    const days = Math.floor((place - room) / Math.max(1, limits.dailyPostLimit)) + 1;
    return { ...slot, rolledAt: slot.at + days * HIGHLIGHT_MS_PER_DAY };
  });
}

function scheduleProblem(
  start: number,
  gap: number,
  now: number,
  limits: HighlightTiktokScheduleLimits,
  slots: readonly HighlightTiktokScheduleSlot[],
): HighlightScheduleProblem | null {
  if (Number.isNaN(start)) {
    return HighlightScheduleProblem.NO_START;
  }
  const badGap = highlightGapProblem(gap, limits.maxGapMinutes);
  if (badGap !== null) {
    return badGap;
  }
  if (slots.some((slot) => Number.isNaN(slot.at))) {
    return HighlightScheduleProblem.NO_TIME;
  }
  const times = slots.length === 0 ? [start] : slots.map((slot) => slot.at);
  const earliest = Math.min(...times);
  if (earliest < now - HIGHLIGHT_TIKTOK_PAST_TOLERANCE_MS) {
    return HighlightScheduleProblem.IN_PAST;
  }
  if (Math.max(...times, start) > now + limits.maxHoldHours * HIGHLIGHT_MS_PER_HOUR) {
    return HighlightScheduleProblem.TOO_FAR;
  }
  const latestFirst =
    holdBase(limits.latestPendingAt, now) + limits.maxGapMinutes * HIGHLIGHT_MS_PER_MINUTE;
  if (earliest > latestFirst) {
    return HighlightScheduleProblem.FIRST_TOO_LATE;
  }
  return highlightSpacingProblem(slots, limits.maxGapMinutes);
}

/**
 * Every clip's post time, what is wrong and the request. "Post now" starts at `now`. The server
 * stays the authority: it re-plans, and its `publishAt` is what the list shows.
 */
export function buildHighlightTiktokSchedulePlan(
  draft: HighlightScheduleDraft,
  clips: readonly HighlightScheduleClip[],
  limits: HighlightTiktokScheduleLimits,
  now: number,
): HighlightTiktokSchedulePlan {
  const start =
    draft.timing === HighlightPublishTiming.NOW ? now : fromHighlightLocalInput(draft.start);
  const gap = parseHighlightGap(draft.gap);
  const base = highlightScheduleSlots({
    start,
    gap,
    edits: draft.edits,
    clips,
    earliest: now - HIGHLIGHT_TIKTOK_PAST_TOLERANCE_MS,
  });
  const slots = withRollOver(base, limits);
  const problem = scheduleProblem(start, gap, now, limits, slots);
  return {
    slots,
    problem,
    request: problem === null ? highlightScheduleRequest(start, gap, slots) : null,
  };
}
