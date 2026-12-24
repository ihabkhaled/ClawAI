import { FeatureAccessState, ProductFeature } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type { HighlightPolicyDraft } from '@/types/highlight-admin.types';
import { adminPlanAccessRows, adminRoleAccessRows } from '@/utilities/admin-feature-access.utility';
import {
  highlightPolicyAddedRows,
  withHighlightAddedSettings,
} from '@/utilities/highlight-policy-added.utility';
import {
  longContextRequestFields,
  resolveLongContextErrors,
} from '@/utilities/model-cost-long-context.utility';
import { isPolicyConflict } from '@/utilities/policy-conflict.utility';

const t = (key: string): string => key;
const draft = (texts: Record<string, string>): HighlightPolicyDraft => ({
  config: {} as never,
  texts,
});
const DEFAULTS = {
  platformFreeDailyBudgetMicroUsd: 5_000_000,
  probesPerUserPerDay: 60,
  resultRetentionHours: 4,
  maxUploadBytes: 4 * 1024 ** 3,
  maxOpenUploadBytesPerUser: 4 * 1024 ** 3,
  freeMaxOpenUploadBytesPerUser: 1024 ** 3,
  freeUploadSharePercent: 50,
  failedUploadRetentionHours: 24,
  partialUploadRetentionHours: 24,
  uploadsPerDayFloor: 5,
  youtubeMaxAccountsPerUser: 5,
  youtubeOpenPublicationsPerUser: 100,
  youtubeScheduleMaxGapMinutes: 60,
  youtubeScheduleMinLeadMinutes: 15,
  youtubeScheduleLateLeadMinutes: 5,
  youtubeScheduleMaxDaysAhead: 30,
  tiktokScheduleMaxGapMinutes: 60,
  tiktokDefaultGapMinutes: 30,
  tiktokScheduleMaxHoldHours: 96,
  tiktokScheduleLateGraceMinutes: 5,
  tiktokDailyPostsPerAccount: 15,
  tiktokMaxAccountsPerUser: 3,
  tiktokMaxPendingPostsPerUser: 60,
  tiktokMaxHeldBytes: 20 * 1024 ** 3,
  tiktokPullUrlMinutes: 120,
  tiktokMaxPostAttempts: 3,
  tiktokProcessingTimeoutHours: 6,
  tiktokRetryDelayMinutes: 5,
  maxSearchesPerJob: 40,
  candidatesPerClip: 5,
  maxCandidates: 150,
  unpaidDailyLimitMicroUsd: 1_000_000,
  providerWordMinMatchPercent: 80,
};

describe('optional Highlight settings', () => {
  it('shows the default as a placeholder and never writes it on its own', () => {
    const rows = highlightPolicyAddedRows(draft({}), DEFAULTS, new Map());
    expect(rows.map((row) => [row.value, row.placeholder])).toEqual([
      ['', '5.00'],
      ['', '60'],
      ['', '4'],
      ['', '4'],
      ['', '4096'],
      ['', '1024'],
      ['', '50'],
      ['', '24'],
      ['', '24'],
      ['', '5'],
      ['', '5'],
      ['', '100'],
      ['', '60'],
      ['', '15'],
      ['', '5'],
      ['', '30'],
      ['', '60'],
      ['', '30'],
      ['', '96'],
      ['', '5'],
      ['', '15'],
      ['', '3'],
      ['', '60'],
      ['', '20'],
      ['', '120'],
      ['', '3'],
      ['', '6'],
      ['', '5'],
      ['', '80'],
      ['', '40'],
      ['', '5'],
      ['', '150'],
      ['', '1.00'],
    ]);
    const built = withHighlightAddedSettings({ config: {} as never, invalidPaths: [] }, {});
    expect(built.config).toEqual({});
  });

  it('types the largest upload in whole GiB and stores bytes', () => {
    const typed = withHighlightAddedSettings(
      { config: {} as never, invalidPaths: [] },
      { maxUploadBytes: '12', youtubeMaxAccountsPerUser: '3' },
    );
    expect(typed.config).toEqual({ maxUploadBytes: 12 * 1024 ** 3, youtubeMaxAccountsPerUser: 3 });
    const shown = highlightPolicyAddedRows(
      { config: { maxUploadBytes: 12 * 1024 ** 3 } as never, texts: {} },
      DEFAULTS,
      new Map(),
    );
    expect(shown.find((row) => row.path === 'maxUploadBytes')?.value).toBe('12');
    const bad = withHighlightAddedSettings(
      { config: {} as never, invalidPaths: [] },
      { maxUploadBytes: '1.5' },
    );
    expect(bad.invalidPaths).toEqual(['maxUploadBytes']);
  });

  it('writes a typed value, removes a cleared one and refuses a bad one', () => {
    const typed = withHighlightAddedSettings(
      { config: { probesPerUserPerDay: 10 } as never, invalidPaths: [] },
      { platformFreeDailyBudgetMicroUsd: '7.5', probesPerUserPerDay: '' },
    );
    expect(typed.config).toEqual({ platformFreeDailyBudgetMicroUsd: 7_500_000 });
    const bad = withHighlightAddedSettings(
      { config: {} as never, invalidPaths: [] },
      { probesPerUserPerDay: 'many' },
    );
    expect(bad.invalidPaths).toEqual(['probesPerUserPerDay']);
  });

  it('edits the shortlist size: candidates per clip and the most candidates a job keeps', () => {
    const rows = highlightPolicyAddedRows(
      { config: { candidatesPerClip: 7, maxCandidates: 120 } as never, texts: {} },
      DEFAULTS,
      new Map(),
    );
    expect(rows.find((row) => row.path === 'candidatesPerClip')).toMatchObject({
      labelKey: 'highlights.admin.candidatesPerClip',
      value: '7',
      placeholder: '5',
    });
    expect(rows.find((row) => row.path === 'maxCandidates')).toMatchObject({
      labelKey: 'highlights.admin.maxCandidates',
      value: '120',
      placeholder: '150',
    });
    const typed = withHighlightAddedSettings(
      { config: { maxCandidates: 120 } as never, invalidPaths: [] },
      { candidatesPerClip: '8', maxCandidates: '' },
    );
    // A blank field removes the key, so an older server is never sent one it does not know.
    expect(typed.config).toEqual({ candidatesPerClip: 8 });
    const bad = withHighlightAddedSettings(
      { config: {} as never, invalidPaths: [] },
      { candidatesPerClip: '2.5' },
    );
    expect(bad.invalidPaths).toEqual(['candidatesPerClip']);
  });
});

describe('the unpaid daily limit setting (ADR-305)', () => {
  it('is typed in dollars and sent in micro-USD, blank removes it', () => {
    const typed = withHighlightAddedSettings(
      { config: {} as never, invalidPaths: [] },
      { unpaidDailyLimitMicroUsd: '2.5' },
    );
    expect(typed.config).toEqual({ unpaidDailyLimitMicroUsd: 2_500_000 });
    const blank = withHighlightAddedSettings(
      { config: { unpaidDailyLimitMicroUsd: 1 } as never, invalidPaths: [] },
      { unpaidDailyLimitMicroUsd: '' },
    );
    expect(blank.config).toEqual({});
  });
});

describe('long-prompt price tier', () => {
  const empty = {
    thresholdTokens: '',
    inputDollarsPerMillion: '',
    cachedInputDollarsPerMillion: '',
    outputDollarsPerMillion: '',
  };

  it('removes the tier when every field is empty', () => {
    expect(longContextRequestFields(empty)).toEqual({
      longContextThresholdTokens: null,
      longContextInputPerMillionMicroUsd: null,
      longContextCachedInputPerMillionMicroUsd: null,
      longContextOutputPerMillionMicroUsd: null,
    });
    expect(Object.values(resolveLongContextErrors(empty, t)).every((e) => e === null)).toBe(true);
  });

  it('needs threshold, input and output together; cached stays optional', () => {
    const partial = resolveLongContextErrors({ ...empty, inputDollarsPerMillion: '4' }, t);
    expect(partial.thresholdTokens).toBe('featureAccess.longContext.thresholdInvalid');
    expect(partial.outputDollarsPerMillion).toBe('featureAccess.longContext.allThree');
    expect(partial.cachedInputDollarsPerMillion).toBeNull();
    expect(
      longContextRequestFields({
        thresholdTokens: '200000',
        inputDollarsPerMillion: '4',
        cachedInputDollarsPerMillion: '',
        outputDollarsPerMillion: '18',
      }),
    ).toEqual({
      longContextThresholdTokens: 200_000,
      longContextInputPerMillionMicroUsd: 4_000_000,
      longContextCachedInputPerMillionMicroUsd: null,
      longContextOutputPerMillionMicroUsd: 18_000_000,
    });
  });
});

describe('admin access tables', () => {
  it('marks a changed plan state and a plan with its own limits', () => {
    const rows = adminPlanAccessRows({
      plans: [
        {
          id: 'p1',
          slug: 'pro',
          name: 'Pro',
          isActive: true,
          displayOrder: 1,
          featureAccess: { HIGHLIGHTS: FeatureAccessState.ENABLED },
        } as never,
        { id: 'p2', slug: 'old', name: 'Old', isActive: false } as never,
      ],
      feature: ProductFeature.HIGHLIGHTS,
      chosen: { p1: FeatureAccessState.LOCKED },
      savingPlanId: null,
      meteredSlugs: ['pro'],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ isDirty: true, hasMeters: true, value: 'LOCKED' });
  });

  it('reads role access from the feature permission; the ADMIN role is always allowed', () => {
    const rows = adminRoleAccessRows(
      [
        { id: 'a', name: 'Admin', slug: 'ADMIN', isSystem: true, permissions: [] } as never,
        { id: 'u', name: 'U', slug: 'USER', isSystem: true, permissions: ['LIVE_USE'] } as never,
        { id: 'c', name: 'C', slug: 'c', isSystem: false, permissions: [] } as never,
      ],
      ProductFeature.LIVE_VIDEOS,
    );
    expect(rows.map((row) => [row.isAdministrator, row.isAllowed])).toEqual([
      [true, true],
      [false, true],
      [false, false],
    ]);
  });
});

describe('policy conflicts', () => {
  it('is a 409 and nothing else', () => {
    expect(isPolicyConflict({ status: 409 })).toBe(true);
    expect(isPolicyConflict({ status: 400 })).toBe(false);
    expect(isPolicyConflict(new Error('x'))).toBe(false);
  });
});
