import { HighlightErrorCode, HighlightVisibility } from '@claw/shared-types';

import {
  highlightKeptVisibility,
  highlightMovedPublishAt,
  highlightScheduleHash,
  highlightScheduleLimits,
  highlightScheduleRefusal,
  highlightScheduleTimes,
  isHighlightPublishLate,
} from '../utilities/highlight-publish-schedule.utility';
import { openPolicy } from './support/youtube-harness';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const MINUTE = 60_000;
const DAY = 86_400_000;
const LIMITS = highlightScheduleLimits(openPolicy());
const CLIPS = ['a', 'b', 'c'];

const at = (minutes: number): string => new Date(NOW.getTime() + minutes * MINUTE).toISOString();

function refusal(
  schedule: {
    startAt: string;
    gapMinutes: number;
    times?: { clipId: string; publishAt: string }[];
  },
  visibility: HighlightVisibility = HighlightVisibility.PUBLIC,
): HighlightErrorCode | null {
  const times = highlightScheduleTimes(schedule, CLIPS);
  return highlightScheduleRefusal({ schedule, visibility, times, limits: LIMITS, now: NOW });
}

describe('the limits', () => {
  it('default to one hour, 15 minutes, 5 minutes and 30 days', () => {
    expect(LIMITS).toEqual({
      maxGapMinutes: 60,
      minLeadMinutes: 15,
      lateLeadMinutes: 5,
      maxDaysAhead: 30,
    });
  });

  it('never call a time late that a request could just have set', () => {
    const limits = highlightScheduleLimits({
      ...openPolicy(),
      youtubeScheduleMinLeadMinutes: 3,
      youtubeScheduleLateLeadMinutes: 90,
    });

    expect(limits.lateLeadMinutes).toBe(3);
  });
});

describe('the clip times', () => {
  it('are spaced from the start, with an override replacing one', () => {
    const times = highlightScheduleTimes(
      { startAt: at(60), gapMinutes: 30, times: [{ clipId: 'b', publishAt: at(75) }] },
      CLIPS,
    );

    expect(times.map((time) => time.toISOString())).toEqual([at(60), at(75), at(120)]);
  });
});

describe('a refused schedule', () => {
  const override = (first: number, second: number, third: number) => ({
    startAt: at(60),
    gapMinutes: 30,
    times: [
      { clipId: 'a', publishAt: at(first) },
      { clipId: 'b', publishAt: at(second) },
      { clipId: 'c', publishAt: at(third) },
    ],
  });

  it('accepts the widest and the narrowest allowed gap, in any clip order', () => {
    expect(refusal({ startAt: at(60), gapMinutes: 60 })).toBeNull();
    expect(refusal(override(121, 60, 61))).toBeNull();
  });

  it.each([
    ['a gap over the limit', { startAt: at(60), gapMinutes: 61 }, 'GAP_TOO_LARGE'],
    ['overrides further apart than the limit', override(60, 90, 151), 'GAP_TOO_LARGE'],
    ['two clips at one time', override(60, 60, 90), 'GAP_TOO_SMALL'],
    ['a start inside the lead', { startAt: at(14), gapMinutes: 30 }, 'IN_PAST'],
    ['an override in the past', override(-1, 30, 60), 'IN_PAST'],
    ['a start beyond the horizon', { startAt: at((31 * DAY) / MINUTE), gapMinutes: 30 }, 'TOO_FAR'],
  ])('refuses %s', (_name, schedule, code) => {
    expect(refusal(schedule)).toBe(`HIGHLIGHT_SCHEDULE_${code}`);
  });

  it.each([HighlightVisibility.PRIVATE, HighlightVisibility.UNLISTED])(
    'needs PUBLIC, not %s',
    (visibility) => {
      expect(refusal({ startAt: at(60), gapMinutes: 30 }, visibility)).toBe(
        HighlightErrorCode.HIGHLIGHT_SCHEDULE_NEEDS_PUBLIC,
      );
    },
  );
});

describe('the fingerprint', () => {
  const base = { startAt: '2026-12-23T10:00:00.000Z', gapMinutes: 30 };

  it('is the same for the same instants written differently', () => {
    expect(highlightScheduleHash({ ...base, startAt: '2026-12-23T12:00:00+02:00' })).toBe(
      highlightScheduleHash(base),
    );
  });

  it('differs for another start, gap or override, and is null without a schedule', () => {
    const values = [
      base,
      { ...base, gapMinutes: 31 },
      { ...base, startAt: '2026-12-23T10:01:00.000Z' },
      { ...base, times: [{ clipId: 'a', publishAt: base.startAt }] },
    ].map((schedule) => highlightScheduleHash(schedule));

    expect(new Set(values).size).toBe(values.length);
    expect(highlightScheduleHash(undefined)).toBeNull();
  });
});

describe('a late upload', () => {
  const minutes = (value: number): Date => new Date(NOW.getTime() + value * MINUTE);

  it('is one whose time passed or is nearer than the late lead', () => {
    expect(isHighlightPublishLate(minutes(-1), LIMITS, NOW)).toBe(true);
    expect(isHighlightPublishLate(minutes(4), LIMITS, NOW)).toBe(true);
    expect(isHighlightPublishLate(minutes(5), LIMITS, NOW)).toBe(false);
  });

  it('moves one gap after the latest of the channel, never inside the lead', () => {
    expect(highlightMovedPublishAt(null, 30, LIMITS, NOW)).toEqual(minutes(15));
    expect(highlightMovedPublishAt(minutes(-500), 30, LIMITS, NOW)).toEqual(minutes(15));
    expect(highlightMovedPublishAt(minutes(40), 30, LIMITS, NOW)).toEqual(minutes(70));
    expect(highlightMovedPublishAt(minutes(40), 90, LIMITS, NOW)).toEqual(minutes(100));
  });
});

describe('the reported visibility', () => {
  const later = new Date(NOW.getTime() + MINUTE);
  const earlier = new Date(NOW.getTime() - MINUTE);

  it('ignores private only while the video waits for its time', () => {
    const { PRIVATE, PUBLIC } = HighlightVisibility;

    expect(highlightKeptVisibility(later, PRIVATE, NOW)).toBeNull();
    expect(highlightKeptVisibility(later, PUBLIC, NOW)).toBe(PUBLIC);
    expect(highlightKeptVisibility(earlier, PRIVATE, NOW)).toBe(PRIVATE);
    expect(highlightKeptVisibility(null, PRIVATE, NOW)).toBe(PRIVATE);
  });
});
