import { describe, expect, it } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { highlightUploadDailyCap } from '../../upload/utilities/highlight-upload-rules.utility';
import { HIGHLIGHT_POLICY_BOUNDS } from '../constants/highlight-policy-bounds.constants';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';

const RANGES = {
  youtubeMaxAccountsPerUser: [1, 20],
  youtubeOpenPublicationsPerUser: [1, 500],
  uploadsPerDayFloor: [1, 100],
  maxSearchesPerJob: [1, 100],
  partialUploadRetentionHours: [1, 72],
  youtubeScheduleMaxGapMinutes: [1, 60],
  youtubeScheduleMinLeadMinutes: [2, 1440],
  youtubeScheduleLateLeadMinutes: [1, 1440],
  youtubeScheduleMaxDaysAhead: [1, 180],
} as const;

const seed = () => seededPolicy({ featureEnabled: false });

describe('limits an administrator may change', () => {
  it('are optional and never seeded', () => {
    const parsed = highlightPolicySchema.parse(seed());
    for (const key of Object.keys(RANGES)) expect(parsed).not.toHaveProperty(key);
  });

  it.each(Object.entries(RANGES))('%s is accepted only inside its range', (key, [min, max]) => {
    const accepts = (value: number): boolean =>
      highlightPolicySchema.safeParse({ ...seed(), [key]: value }).success;
    expect([accepts(min), accepts(max)]).toEqual([true, true]);
    expect([accepts(min - 1), accepts(max + 1), accepts(min + 0.5)]).toEqual([false, false, false]);
  });

  it('send the editor a range for every optional number', () => {
    expect(Object.keys(HIGHLIGHT_POLICY_BOUNDS.added)).toEqual(
      expect.arrayContaining([
        ...Object.keys(RANGES),
        'freeMaxOpenUploadBytesPerUser',
        'freeUploadSharePercent',
        'failedUploadRetentionHours',
      ]),
    );
  });

  it('keep five uploads a day as the floor until the policy names another', () => {
    expect(highlightUploadDailyCap({ jobsPerDay: 0 })).toBe(5);
    expect(highlightUploadDailyCap({ jobsPerDay: 0 }, { uploadsPerDayFloor: 2 })).toBe(2);
    expect(highlightUploadDailyCap({ jobsPerDay: 4 }, { uploadsPerDayFloor: 2 })).toBe(12);
  });
});

describe('the YouTube video-download switch and the largest upload (ADR-272)', () => {
  const accepts = (extra: object): boolean =>
    highlightPolicySchema.safeParse({ ...seed(), ...extra }).success;

  it('is an optional boolean, never seeded', () => {
    expect(highlightPolicySchema.parse(seed())).not.toHaveProperty('youtubeDownloadEnabled');
    expect(accepts({ youtubeDownloadEnabled: false })).toBe(true);
    expect(accepts({ youtubeDownloadEnabled: true })).toBe(true);
    expect(accepts({ youtubeDownloadEnabled: 'no' })).toBe(false);
  });

  it('holds the largest upload to 20 GiB and a whole number of bytes', () => {
    const GIB = 1024 ** 3;
    expect(accepts({ maxUploadBytes: 20 * GIB })).toBe(true);
    expect(accepts({ maxUploadBytes: 20 * GIB + 1 })).toBe(false);
    expect(accepts({ maxUploadBytes: 0 })).toBe(false);
    expect(HIGHLIGHT_POLICY_BOUNDS.added.maxUploadBytes.max).toBe(20 * GIB);
  });
});
