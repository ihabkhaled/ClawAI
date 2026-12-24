import {
  HighlightPublicationStatus,
  type HighlightPublicationView,
  HighlightRenditionAspect,
  HighlightVisibility,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HighlightPublishTiming, HighlightScheduleProblem } from '@/enums/highlight.enum';
import type { HighlightScheduleDraft } from '@/types/highlight-schedule.types';
import { highlightClip } from '@/utilities/__tests__/highlight-ui.fixture';
import {
  buildHighlightSchedulePlan,
  defaultHighlightScheduleStart,
  fromHighlightLocalInput,
  highlightScheduleClips,
  toHighlightLocalInput,
} from '@/utilities/highlight-schedule.utility';

const MINUTE = 60_000;
const NOW = new Date(2026, 5, 1, 10, 0).getTime();
const CLIPS = [
  { id: 'a', title: 'First' },
  { id: 'b', title: 'Second' },
  { id: 'c', title: 'Third' },
];

function draft(overrides: Partial<HighlightScheduleDraft> = {}): HighlightScheduleDraft {
  return {
    timing: HighlightPublishTiming.SCHEDULE,
    start: '2026-06-01T12:00',
    gap: '30',
    edits: {},
    now: NOW,
    ...overrides,
  };
}

const problemOf = (overrides: Partial<HighlightScheduleDraft>): HighlightScheduleProblem | null =>
  buildHighlightSchedulePlan(draft(overrides), CLIPS, NOW).problem;

describe('the local date and time values', () => {
  it('reads back what it writes, in the time zone of the reader', () => {
    expect(toHighlightLocalInput(NOW)).toBe('2026-06-01T10:00');
    expect(fromHighlightLocalInput('2026-06-01T10:00')).toBe(NOW);
    expect(fromHighlightLocalInput('')).toBeNaN();
  });

  it('suggests a start one hour ahead, rounded up to five minutes', () => {
    expect(defaultHighlightScheduleStart(NOW + MINUTE)).toBe('2026-06-01T11:05');
  });
});

describe('buildHighlightSchedulePlan', () => {
  it('spaces the clips by the gap and sends every time as an instant', () => {
    const plan = buildHighlightSchedulePlan(draft(), CLIPS, NOW);
    const start = fromHighlightLocalInput('2026-06-01T12:00');
    const at = (minutes: number): string => new Date(start + minutes * MINUTE).toISOString();

    expect(plan.slots.map((slot) => slot.value)).toEqual([
      '2026-06-01T12:00',
      '2026-06-01T12:30',
      '2026-06-01T13:00',
    ]);
    expect(plan.problem).toBeNull();
    expect(plan.request).toEqual({
      startAt: at(0),
      gapMinutes: 30,
      times: [
        { clipId: 'a', publishAt: at(0) },
        { clipId: 'b', publishAt: at(30) },
        { clipId: 'c', publishAt: at(60) },
      ],
    });
  });

  it('keeps a time changed by hand', () => {
    const plan = buildHighlightSchedulePlan(
      draft({ edits: { b: '2026-06-01T12:45' } }),
      CLIPS,
      NOW,
    );

    expect(plan.slots[1]?.value).toBe('2026-06-01T12:45');
    expect(plan.request?.times?.[1]?.publishAt).toBe(
      new Date(fromHighlightLocalInput('2026-06-01T12:45')).toISOString(),
    );
  });

  it.each([
    ['no start', { start: '' }, HighlightScheduleProblem.NO_START],
    ['an empty gap', { gap: '' }, HighlightScheduleProblem.GAP_INVALID],
    ['a gap of zero', { gap: '0' }, HighlightScheduleProblem.GAP_INVALID],
    ['half a minute', { gap: '1.5' }, HighlightScheduleProblem.GAP_INVALID],
    ['a gap over an hour', { gap: '61' }, HighlightScheduleProblem.GAP_TOO_LARGE],
    ['a start in the past', { start: '2026-06-01T09:00' }, HighlightScheduleProblem.IN_PAST],
    ['a start too soon', { start: '2026-06-01T10:10' }, HighlightScheduleProblem.IN_PAST],
    ['a start too far ahead', { start: '2026-07-02T12:00' }, HighlightScheduleProblem.TOO_FAR],
    ['a time left empty', { edits: { b: '' } }, HighlightScheduleProblem.NO_TIME],
    [
      'two videos over an hour apart',
      { edits: { c: '2026-06-01T14:00' } },
      HighlightScheduleProblem.GAP_TOO_LARGE,
    ],
    [
      'two videos at the same minute',
      { edits: { b: '2026-06-01T12:00' } },
      HighlightScheduleProblem.GAP_TOO_SMALL,
    ],
  ])('refuses %s', (_name, overrides, problem) => {
    expect(problemOf(overrides)).toBe(problem);
    expect(buildHighlightSchedulePlan(draft(overrides), CLIPS, NOW).request).toBeNull();
  });

  it('accepts a gap of exactly one hour', () => {
    expect(problemOf({ gap: '60' })).toBeNull();
  });
});

describe('highlightScheduleClips', () => {
  const taken = (status: HighlightPublicationStatus): HighlightPublicationView => ({
    id: 'publication-1',
    jobId: 'job-1',
    clipId: 'taken',
    renditionId: 'rendition-1',
    accountId: 'acc-1',
    channelTitle: null,
    aspect: HighlightRenditionAspect.PORTRAIT,
    status,
    visibility: HighlightVisibility.PUBLIC,
    isAutomatic: false,
    madeForKids: false,
    paidPromotion: false,
    syntheticMedia: false,
    videoId: null,
    videoIdRemoved: false,
    progressPercent: 0,
    errorCode: null,
    nextAttemptAt: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    publishedAt: null,
    publishAt: null,
  });
  const ids = (status: HighlightPublicationStatus, clipId: string | null): string[] =>
    highlightScheduleClips(
      [
        highlightClip({ id: 'second', rank: 2 }),
        highlightClip({ id: 'taken', rank: 3, publications: [taken(status)] }),
        highlightClip({ id: 'first', rank: 1 }),
      ],
      clipId,
      HighlightRenditionAspect.PORTRAIT,
      'acc-1',
    ).map((clip) => clip.id);

  it('lists the clips in rank order and leaves out one already on its way', () => {
    expect(ids(HighlightPublicationStatus.QUEUED, null)).toEqual(['first', 'second']);
  });

  it('takes a clip again once its upload failed', () => {
    expect(ids(HighlightPublicationStatus.FAILED, null)).toEqual(['first', 'second', 'taken']);
  });

  it('lists only the clip asked for', () => {
    expect(ids(HighlightPublicationStatus.QUEUED, 'second')).toEqual(['second']);
  });
});
