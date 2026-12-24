import { HighlightPublishTiming, HighlightScheduleProblem } from '@/enums/highlight.enum';
import type { HighlightScheduleDraft } from '@/types/highlight-schedule.types';

/*
 * The next three mirror the seeded defaults of the Highlight policy settings (ADR-313), which this
 * app is not sent. The server decides: an admin's tighter value is shown by its own refusal.
 */
// invariant(wire): the request's smallest gap, fixed by the server's schema
export const HIGHLIGHT_SCHEDULE_MIN_GAP_MINUTES = 1;
// invariant(wire): default of youtubeScheduleMaxGapMinutes, which the server never allows higher
export const HIGHLIGHT_SCHEDULE_MAX_GAP_MINUTES = 60;
// invariant(wire): mirrors the server default, which owns the real editable value (youtubeScheduleMinLeadMinutes)
export const HIGHLIGHT_SCHEDULE_MIN_LEAD_MINUTES = 15;
// invariant(wire): mirrors the server default, which owns the real editable value (youtubeScheduleMaxDaysAhead)
export const HIGHLIGHT_SCHEDULE_MAX_DAYS_AHEAD = 30;
export const HIGHLIGHT_SCHEDULE_DEFAULT_GAP = '30';
/** The suggested start is this far ahead, rounded up to a tidy time. */
// invariant(unit): one hour, so the suggestion is not already past when it is sent
export const HIGHLIGHT_SCHEDULE_DEFAULT_LEAD_MS = 3_600_000;
// invariant(unit): five minutes in milliseconds, the rounding of the suggested start
export const HIGHLIGHT_SCHEDULE_ROUNDING_MS = 300_000;
// invariant(unit): milliseconds in a minute
export const HIGHLIGHT_SCHEDULE_MS_PER_MINUTE = 60_000;

/** The sentence that says why the visibility is locked while scheduling. */
export const HIGHLIGHT_SCHEDULE_PUBLIC_NOTE_ID = 'highlight-schedule-public-note';

/** Nothing is scheduled until the user asks. */
export const HIGHLIGHT_SCHEDULE_EMPTY_DRAFT: HighlightScheduleDraft = {
  timing: HighlightPublishTiming.NOW,
  start: '',
  gap: HIGHLIGHT_SCHEDULE_DEFAULT_GAP,
  edits: {},
  now: 0,
};

/** The sentence of each refusal; the server's own refusals use the same words. */
export const HIGHLIGHT_SCHEDULE_PROBLEM_KEYS: Readonly<Record<HighlightScheduleProblem, string>> = {
  [HighlightScheduleProblem.NO_START]: 'highlights.schedule.problems.noStart',
  [HighlightScheduleProblem.GAP_INVALID]: 'highlights.schedule.problems.gapInvalid',
  [HighlightScheduleProblem.GAP_TOO_LARGE]: 'highlights.errors.scheduleGapTooLarge',
  [HighlightScheduleProblem.GAP_TOO_SMALL]: 'highlights.errors.scheduleGapTooSmall',
  [HighlightScheduleProblem.NO_TIME]: 'highlights.schedule.problems.noTime',
  [HighlightScheduleProblem.IN_PAST]: 'highlights.errors.scheduleInPast',
  [HighlightScheduleProblem.TOO_FAR]: 'highlights.errors.scheduleTooFar',
  // Only TikTok asks this; YouTube's plan never returns it.
  [HighlightScheduleProblem.FIRST_TOO_LATE]: 'highlights.errors.scheduleGapTooLarge',
};
