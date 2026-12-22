import type { HighlightClipView, HighlightRenditionAspect } from '@claw/shared-types';
import { HighlightPublicationStatus } from '@claw/shared-types';

import {
  HIGHLIGHT_SCHEDULE_DEFAULT_LEAD_MS,
  HIGHLIGHT_SCHEDULE_MAX_DAYS_AHEAD,
  HIGHLIGHT_SCHEDULE_MAX_GAP_MINUTES,
  HIGHLIGHT_SCHEDULE_MIN_GAP_MINUTES,
  HIGHLIGHT_SCHEDULE_MIN_LEAD_MINUTES,
  HIGHLIGHT_SCHEDULE_MS_PER_MINUTE,
  HIGHLIGHT_SCHEDULE_ROUNDING_MS,
} from '@/constants/highlight-schedule.constants';
import { HIGHLIGHT_MS_PER_DAY } from '@/constants/highlight.constants';
import { HighlightScheduleProblem } from '@/enums/highlight.enum';
import type {
  HighlightScheduleClip,
  HighlightScheduleDraft,
  HighlightSchedulePlan,
  HighlightScheduleRequest,
  HighlightScheduleSlot,
  HighlightScheduleSlotsInput,
} from '@/types/highlight-schedule.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/** An instant as a `datetime-local` value in the user's time zone. */
export function toHighlightLocalInput(at: number): string {
  const date = new Date(at);
  const day = `${String(date.getFullYear())}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
  return `${day}T${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

/** A `datetime-local` value is read in the user's time zone. NaN when it is empty or broken. */
export function fromHighlightLocalInput(value: string): number {
  return value === '' ? Number.NaN : new Date(value).getTime();
}

export function defaultHighlightScheduleStart(now: number): string {
  const ahead = now + HIGHLIGHT_SCHEDULE_DEFAULT_LEAD_MS;
  return toHighlightLocalInput(
    Math.ceil(ahead / HIGHLIGHT_SCHEDULE_ROUNDING_MS) * HIGHLIGHT_SCHEDULE_ROUNDING_MS,
  );
}

export function highlightTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The clips the server will upload, in its order (rank): the one asked for, or every clip with a
 * finished file of the shape that is not already on its way to this channel.
 */
export function highlightScheduleClips(
  clips: readonly HighlightClipView[],
  clipId: string | null,
  aspect: HighlightRenditionAspect | null,
  accountId: string,
): HighlightScheduleClip[] {
  const chosen = clips.filter((clip) => {
    if (clipId !== null) {
      return clip.id === clipId;
    }
    const rendition = readyHighlightRenditions(clip).find((item) => item.aspect === aspect);
    return (
      rendition !== undefined &&
      !clip.publications.some(
        (publication) =>
          publication.accountId === accountId &&
          publication.renditionId === rendition.id &&
          publication.status !== HighlightPublicationStatus.FAILED &&
          publication.status !== HighlightPublicationStatus.CANCELLED,
      )
    );
  });
  return chosen
    .toSorted((first, second) => first.rank - second.rank)
    .map((clip) => ({ id: clip.id, title: clip.title }));
}

export function parseHighlightGap(value: string): number {
  return /^\d+$/u.test(value.trim()) ? Number(value) : Number.NaN;
}

export function highlightGapProblem(
  gap: number,
  maxGapMinutes: number,
): HighlightScheduleProblem | null {
  if (Number.isNaN(gap) || gap < HIGHLIGHT_SCHEDULE_MIN_GAP_MINUTES) {
    return HighlightScheduleProblem.GAP_INVALID;
  }
  return gap > maxGapMinutes ? HighlightScheduleProblem.GAP_TOO_LARGE : null;
}

/** The server's rule: videos that follow each other in time are 1 to the largest gap apart. */
export function highlightSpacingProblem(
  slots: readonly HighlightScheduleSlot[],
  maxGapMinutes: number,
): HighlightScheduleProblem | null {
  const largest = maxGapMinutes * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
  const ordered = slots.map((slot) => slot.at).toSorted((first, second) => first - second);
  const gaps = ordered.slice(1).map((at, index) => at - (ordered[index] ?? at));
  if (gaps.some((gap) => gap > largest)) {
    return HighlightScheduleProblem.GAP_TOO_LARGE;
  }
  return gaps.some((gap) => gap < HIGHLIGHT_SCHEDULE_MS_PER_MINUTE)
    ? HighlightScheduleProblem.GAP_TOO_SMALL
    : null;
}

/** Every clip's time: the user's own edit, else the start plus its place times the gap. */
export function highlightScheduleSlots({
  start,
  gap,
  edits,
  clips,
  earliest,
}: HighlightScheduleSlotsInput): HighlightScheduleSlot[] {
  return clips.map((clip, index): HighlightScheduleSlot => {
    const edit = edits[clip.id];
    const computed = start + index * gap * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
    const at = edit === undefined ? computed : fromHighlightLocalInput(edit);
    const value = edit ?? (Number.isNaN(computed) ? '' : toHighlightLocalInput(computed));
    return {
      clipId: clip.id,
      title: clip.title,
      value,
      at,
      isInvalid: Number.isNaN(at) || at < earliest,
    };
  });
}

/** The `schedule` to send: all times, so what is previewed is what is published. */
export function highlightScheduleRequest(
  start: number,
  gap: number,
  slots: readonly HighlightScheduleSlot[],
): HighlightScheduleRequest {
  const times = slots.map((slot) => ({
    clipId: slot.clipId,
    publishAt: new Date(slot.at).toISOString(),
  }));
  return {
    startAt: new Date(start).toISOString(),
    gapMinutes: gap,
    ...(times.length === 0 ? {} : { times }),
  };
}

/** The soonest a video may be set to go public. */
function earliestAllowed(now: number): number {
  return now + HIGHLIGHT_SCHEDULE_MIN_LEAD_MINUTES * HIGHLIGHT_SCHEDULE_MS_PER_MINUTE;
}

function scheduleProblem(
  start: number,
  gap: number,
  now: number,
  slots: readonly HighlightScheduleSlot[],
): HighlightScheduleProblem | null {
  if (Number.isNaN(start)) {
    return HighlightScheduleProblem.NO_START;
  }
  const badGap = highlightGapProblem(gap, HIGHLIGHT_SCHEDULE_MAX_GAP_MINUTES);
  if (badGap !== null) {
    return badGap;
  }
  if (slots.some((slot) => Number.isNaN(slot.at))) {
    return HighlightScheduleProblem.NO_TIME;
  }
  const earliest = slots.length === 0 ? start : Math.min(...slots.map((slot) => slot.at));
  if (earliest < earliestAllowed(now)) {
    return HighlightScheduleProblem.IN_PAST;
  }
  if (Math.max(earliest, start) > now + HIGHLIGHT_SCHEDULE_MAX_DAYS_AHEAD * HIGHLIGHT_MS_PER_DAY) {
    return HighlightScheduleProblem.TOO_FAR;
  }
  return highlightSpacingProblem(slots, HIGHLIGHT_SCHEDULE_MAX_GAP_MINUTES);
}

/**
 * Every clip's time (the user's own edit, else start plus its place times the gap), what is wrong,
 * and the request. All times are sent, so what is previewed is what is published.
 */
export function buildHighlightSchedulePlan(
  draft: HighlightScheduleDraft,
  clips: readonly HighlightScheduleClip[],
  now: number,
): HighlightSchedulePlan {
  const start = fromHighlightLocalInput(draft.start);
  const gap = parseHighlightGap(draft.gap);
  const slots = highlightScheduleSlots({
    start,
    gap,
    edits: draft.edits,
    clips,
    earliest: earliestAllowed(now),
  });
  const problem = scheduleProblem(start, gap, now, slots);
  return {
    slots,
    problem,
    request: problem === null ? highlightScheduleRequest(start, gap, slots) : null,
  };
}
