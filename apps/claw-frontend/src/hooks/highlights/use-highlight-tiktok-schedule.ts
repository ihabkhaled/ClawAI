import { useState } from 'react';

import { HIGHLIGHT_SCHEDULE_EMPTY_DRAFT } from '@/constants/highlight-schedule.constants';
import { HighlightPublishTiming } from '@/enums/highlight.enum';
import type {
  HighlightScheduleClip,
  HighlightScheduleDraft,
} from '@/types/highlight-schedule.types';
import type {
  HighlightTiktokScheduleLimits,
  UseHighlightTiktokScheduleResult,
} from '@/types/highlight-tiktok.types';
import { highlightTimeZone } from '@/utilities/highlight-schedule.utility';
import {
  buildHighlightTiktokSchedulePlan,
  defaultHighlightTiktokStart,
} from '@/utilities/highlight-tiktok-schedule.utility';

/**
 * "Post now" or a start, and a gap between videos. The gap starts at the server's default. Changing
 * the start or the gap works every time out again, so the edits made by hand are dropped then.
 */
export function useHighlightTiktokSchedule(
  clips: readonly HighlightScheduleClip[],
  limits: HighlightTiktokScheduleLimits,
  defaultGapMinutes: number,
): UseHighlightTiktokScheduleResult {
  // `gap` stays empty until the user types one: the server's default arrives with the creator info.
  const [draft, setDraft] = useState<HighlightScheduleDraft>(() => ({
    ...HIGHLIGHT_SCHEDULE_EMPTY_DRAFT,
    now: Date.now(),
  }));
  const [typedGap, setTypedGap] = useState<string | null>(null);
  const gap = typedGap ?? String(Math.min(defaultGapMinutes, limits.maxGapMinutes));
  const current = { ...draft, gap };
  const plan = buildHighlightTiktokSchedulePlan(current, clips, limits, draft.now);
  const change = (patch: Partial<HighlightScheduleDraft>): void => {
    const now = Date.now();
    setDraft((previous) => ({ ...previous, ...patch, now }));
  };

  return {
    timing: draft.timing,
    isScheduled: draft.timing === HighlightPublishTiming.SCHEDULE,
    start: draft.start,
    gap,
    timeZone: highlightTimeZone(),
    slots: plan.slots,
    problem: plan.problem,
    setTiming: (timing) =>
      change({
        timing,
        edits: {},
        start:
          draft.start === ''
            ? defaultHighlightTiktokStart(
                limits.latestPendingAt,
                Number(gap) || defaultGapMinutes,
                limits.maxGapMinutes,
                Date.now(),
              )
            : draft.start,
      }),
    setStart: (start) => change({ start, edits: {} }),
    setGap: (value) => {
      setTypedGap(value);
      change({ edits: {} });
    },
    setTime: (clipId, value) => change({ edits: { ...draft.edits, [clipId]: value } }),
    confirm: () => {
      const now = Date.now();
      setDraft((previous) => ({ ...previous, now }));
      return buildHighlightTiktokSchedulePlan(current, clips, limits, now).request;
    },
  };
}
