import {
  HighlightAspect,
  HighlightCategory,
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionAspect,
  HighlightRenditionStatus,
  HighlightStage,
  HighlightStageStatus,
  HighlightVisibility,
  HighlightYoutubeAvailability,
  Locale,
} from '@claw/shared-types';
import type {
  HighlightClipView,
  HighlightConfigResponse,
  HighlightEstimateResponse,
  HighlightJobDetail,
  HighlightMaybeListResponse,
  HighlightMaybeView,
} from '@claw/shared-types';

import { Locale as UiLocale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';

/** The real English dictionary, so a wrong key shows as a raw key. */
export function englishT(key: string, params?: Record<string, string | number>): string {
  return resolveTranslation(getDictionary(UiLocale.EN), key, params);
}

export function highlightConfig(
  overrides: Partial<HighlightConfigResponse> = {},
): HighlightConfigResponse {
  return {
    featureAvailable: true,
    planAllowed: true,
    refusal: null,
    policyVersion: 3,
    limits: {
      maxSourceSeconds: 3600,
      maxClips: 10,
      maxOutputHeight: 1080,
      concurrentJobs: 1,
      jobsPerDay: 3,
      jobsPerMonth: 4,
      jobsUsedThisMonth: 1,
      minClipMs: 15_000,
      maxClipMs: 180_000,
      defaultClipMinMs: 20_000,
      defaultClipMaxMs: 60_000,
      minModels: 3,
      maxModels: 5,
      minVisionModels: 2,
      userNoteMaxChars: 500,
    },
    categoryPacks: [],
    languages: [Locale.EN, Locale.AR],
    rightsVersion: 'highlight-rights-v1',
    youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
    defaultApprovedMaxMicroUsd: 50_000_000,
    maxApprovedMaxMicroUsd: 100_000_000,
    ...overrides,
  };
}

export function highlightEstimate(
  overrides: Partial<HighlightEstimateResponse> = {},
): HighlightEstimateResponse {
  return {
    lowMicroUsd: 1_000_000,
    highMicroUsd: 2_500_000,
    policyVersion: 3,
    defaultApprovedMaxMicroUsd: 50_000_000,
    maxApprovedMaxMicroUsd: 100_000_000,
    sourceMinutes: 30,
    renditionCount: 5,
    modelsPaidByClawAi: false,
    resultRetentionHours: 2,
    models: [1, 2, 3].map((index) => ({
      provider: 'GEMINI',
      model: `m${String(index)}`,
      supportsVision: index < 3,
      refusal: null,
    })),
    ...overrides,
  };
}

export function highlightClip(overrides: Partial<HighlightClipView> = {}): HighlightClipView {
  return {
    id: 'clip-1',
    jobId: 'job-1',
    rank: 1,
    startMs: 61_000,
    endMs: 95_000,
    category: HighlightCategory.FUNNY,
    status: HighlightClipStatus.READY,
    title: 'A great moment',
    description: 'Line one\nLine two',
    tags: 'one, two, three',
    language: Locale.EN,
    copyVersion: 2,
    editedByUser: false,
    score: 87,
    explanation: null,
    renditions: [
      {
        id: 'rendition-1',
        aspect: HighlightRenditionAspect.PORTRAIT,
        renderVersion: 1,
        status: HighlightRenditionStatus.READY,
        width: 720,
        height: 1280,
        sizeBytes: 1000,
        durationMs: 34_000,
        hasThumbnail: false,
        errorCode: null,
      },
    ],
    publications: [],
    expiresAt: null,
    ...overrides,
  };
}

export function highlightJob(overrides: Partial<HighlightJobDetail> = {}): HighlightJobDetail {
  return {
    id: 'job-1',
    status: HighlightJobStatus.RUNNING,
    currentStage: HighlightStage.SCAN,
    progressPercent: 20,
    title: 'My video',
    platform: 'vimeo',
    watchUrl: 'https://vimeo.com/1',
    durationMs: 600_000,
    aspect: HighlightAspect.PORTRAIT,
    clipCountRequested: 5,
    clipCountReady: 0,
    chargedMicroUsd: 100,
    approvedMaxMicroUsd: 50_000_000,
    walletChargeMicroUsd: 0,
    modelsPaidByClawAi: false,
    pauseReason: null,
    failureCode: null,
    failureReasons: [],
    createdAt: '2026-11-29T10:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    sourceExpiresAt: null,
    clipsExpireAt: null,
    resultsExpired: false,
    retryable: false,
    resultRetentionHours: 2,
    settings: {
      outputLanguage: Locale.EN,
      aspect: HighlightAspect.PORTRAIT,
      clipCount: 5,
      clipMinMs: 20_000,
      clipMaxMs: 60_000,
      categories: [HighlightCategory.FUNNY],
    },
    models: [],
    publish: { visibility: HighlightVisibility.PRIVATE, autoUpload: false },
    policyVersion: 3,
    estimateLowMicroUsd: 1,
    estimateHighMicroUsd: 2,
    rightsAttested: false,
    youtubeUpload: HighlightYoutubeAvailability.AVAILABLE,
    stages: [
      {
        stage: HighlightStage.SCAN,
        status: HighlightStageStatus.RUNNING,
        unitsTotal: 4,
        unitsDone: 1,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      },
    ],
    researchNotes: [],
    ...overrides,
  };
}

export function highlightMaybe(overrides: Partial<HighlightMaybeView> = {}): HighlightMaybeView {
  return {
    id: 'candidate-1',
    startMs: 120_000,
    endMs: 150_000,
    category: HighlightCategory.FUNNY,
    score: 48,
    reason: 'A short joke that lands only with the context before it.',
    jurorCount: 3,
    ...overrides,
  };
}

export function highlightMaybeList(
  overrides: Partial<HighlightMaybeListResponse> = {},
): HighlightMaybeListResponse {
  return {
    items: [highlightMaybe()],
    openPlaces: 1,
    canPick: true,
    pickCostMicroUsd: 30_000,
    approvedMaxMicroUsd: 1_000_000,
    chargedMicroUsd: 200_000,
    requiredApprovedMaxMicroUsd: null,
    ...overrides,
  };
}
