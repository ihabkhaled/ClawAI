import { useState } from 'react';

import { HIGHLIGHT_SCHEDULE_EMPTY_DRAFT } from '@/constants/highlight-schedule.constants';
import { HighlightPublishTiming } from '@/enums/highlight.enum';
import type {
  HighlightScheduleClip,
  HighlightScheduleDraft,
  UseHighlightPublishScheduleResult,
} from '@/types/highlight-schedule.types';
import {
  buildHighlightSchedulePlan,
  defaultHighlightScheduleStart,
  highlightTimeZone,
} from '@/utilities/highlight-schedule.utility';

/**
 * "Publish now" or a start and a gap, with a time for every clip. Changing the start or the gap
 * works every time out again, so the edits made by hand are dropped then.
 */
export function useHighlightPublishSchedule(
  clips: readonly HighlightScheduleClip[],
): UseHighlightPublishScheduleResult {
  const [draft, setDraft] = useState<HighlightScheduleDraft>(HIGHLIGHT_SCHEDULE_EMPTY_DRAFT);
  const isScheduled = draft.timing === HighlightPublishTiming.SCHEDULE;
  const plan = isScheduled ? buildHighlightSchedulePlan(draft, clips, draft.now) : null;
  const change = (patch: Partial<HighlightScheduleDraft>): void => {
    const now = Date.now();
    setDraft((current) => ({ ...current, ...patch, now }));
  };

  return {
    isScheduled,
    timing: draft.timing,
    start: draft.start,
    gap: draft.gap,
    timeZone: highlightTimeZone(),
    slots: plan?.slots ?? [],
    problem: plan?.problem ?? null,
    setTiming: (timing) =>
      change({
        timing,
        start: draft.start === '' ? defaultHighlightScheduleStart(Date.now()) : draft.start,
      }),
    setStart: (start) => change({ start, edits: {} }),
    setGap: (gap) => change({ gap, edits: {} }),
    setTime: (clipId, value) => change({ edits: { ...draft.edits, [clipId]: value } }),
    confirm: () => {
      const now = Date.now();
      setDraft((current) => ({ ...current, now }));
      return buildHighlightSchedulePlan(draft, clips, now).request;
    },
  };
}
