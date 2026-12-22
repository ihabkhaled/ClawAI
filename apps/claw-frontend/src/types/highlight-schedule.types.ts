import type { HighlightCreatePublicationRequest } from '@claw/shared-types';

import type { HighlightPublishTiming, HighlightScheduleProblem } from '@/enums/highlight.enum';

/** The `schedule` of a publish request. */
export type HighlightScheduleRequest = NonNullable<HighlightCreatePublicationRequest['schedule']>;

/** The schedule as typed. Times are `datetime-local` values: the user's own time zone. */
export type HighlightScheduleDraft = {
  timing: HighlightPublishTiming;
  start: string;
  gap: string;
  /** Times the user changed by hand, by clip id. */
  edits: Readonly<Record<string, string>>;
  /** When the draft was last touched: what "in the past" is measured against. */
  now: number;
};

/** A clip that will be uploaded, in the order the server publishes them. */
export type HighlightScheduleClip = { id: string; title: string };

/** What the preview's times are worked out from. */
export type HighlightScheduleSlotsInput = {
  start: number;
  gap: number;
  edits: Readonly<Record<string, string>>;
  clips: readonly HighlightScheduleClip[];
  /** A time before this is marked. */
  earliest: number;
};

/** One line of the preview. `at` is NaN while the clip has no readable time. */
export type HighlightScheduleSlot = {
  clipId: string;
  title: string;
  value: string;
  at: number;
  isInvalid: boolean;
};

export type HighlightSchedulePlan = {
  slots: HighlightScheduleSlot[];
  problem: HighlightScheduleProblem | null;
  /** Null while there is a problem. */
  request: HighlightScheduleRequest | null;
};

export type UseHighlightPublishScheduleResult = {
  isScheduled: boolean;
  timing: HighlightPublishTiming;
  start: string;
  gap: string;
  /** The IANA name of the time zone the times are shown in. */
  timeZone: string;
  slots: HighlightScheduleSlot[];
  problem: HighlightScheduleProblem | null;
  setTiming: (timing: HighlightPublishTiming) => void;
  setStart: (start: string) => void;
  setGap: (gap: string) => void;
  setTime: (clipId: string, value: string) => void;
  /** Checks again against the clock and returns what to send, or null when refused. */
  confirm: () => HighlightScheduleRequest | null;
};
