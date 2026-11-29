// Builders for the selection and copy specs: no model, no database, no file.
import {
  HighlightAspect,
  HighlightBoundaryQuality,
  HighlightCategory,
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
  HighlightVisibility,
  Locale,
} from '@claw/shared-types';

import { LivePlatform } from '../../../../../generated/prisma';
import type { HighlightJobRuntime } from '../../../contracts/types/highlight-job.types';
import type { StageContext } from '../../../contracts/types/highlight-stage.types';
import type {
  HighlightJurorVote,
  HighlightStoredCandidate,
  HighlightTimeline,
} from '../../types/highlight-selection.types';
import { buildHighlightTimeline } from '../../utilities/highlight-boundary.utility';

export function jobOf(overrides: Partial<HighlightJobRuntime> = {}): HighlightJobRuntime {
  return {
    id: 'job-1',
    userId: 'user-1',
    planSlug: 'pro',
    policyVersion: 1,
    sourceUrl: 'https://video.example.test/private?token=abc',
    sourceIdentity: 'example:1',
    platform: LivePlatform.YOUTUBE,
    watchUrl: 'https://video.example.test/watch/1',
    title: 'Grand final highlights',
    durationMs: 1_800_000,
    outputLanguage: Locale.EN,
    aspect: HighlightAspect.PORTRAIT,
    clipCount: 5,
    clipMinMs: 20_000,
    clipMaxMs: 60_000,
    categories: [HighlightCategory.CLUTCH, HighlightCategory.FUNNY],
    userNote: null,
    publish: {
      visibility: HighlightVisibility.PRIVATE,
      autoUpload: false,
      youtubeAccountId: null,
      madeForKids: null,
      paidPromotion: null,
      syntheticMedia: null,
      notifySubscribers: false,
    },
    approvedMaxMicroUsd: 50_000_000n,
    picks: [0, 1, 2].map((position) => ({
      position,
      provider: `provider-${String(position)}`,
      model: `model-${String(position)}`,
      supportsVision: position < 2,
    })),
    contextBrief: null,
    sourceExpiresAt: null,
    createdAt: new Date('2026-11-29T10:00:00Z'),
    ...overrides,
  };
}

export function contextOf(overrides: Partial<HighlightJobRuntime> = {}): StageContext {
  return {
    lease: { jobId: 'job-1', generation: 1, owner: 'spec' },
    job: jobOf(overrides),
    policy: { minJudgeModels: 2 } as HighlightPolicyConfig,
    plan: {} as HighlightPlanPolicy,
  };
}

export function emptyTimeline(durationMs = 1_800_000): HighlightTimeline {
  return buildHighlightTimeline({ durationMs, signals: [], speech: [] });
}

export function candidateOf(
  index: number,
  overrides: Partial<HighlightStoredCandidate> = {},
): HighlightStoredCandidate {
  const startMs = index * 100_000;
  const key = `c${String(index + 1).padStart(2, '0')}`;
  return {
    id: `id-${key}`,
    candidateKey: key,
    startMs,
    endMs: startMs + 30_000,
    category: HighlightCategory.FUNNY,
    reason: '',
    localScore: 50,
    payoffMs: startMs + 15_000,
    evidence: [{ source: 'SWEEP', atMs: startMs + 15_000, note: null }],
    boundary: HighlightBoundaryQuality.SOFT,
    ...overrides,
  };
}

export function voteOf(
  candidate: HighlightStoredCandidate,
  position: number,
  score: number,
  overrides: Partial<HighlightJurorVote> = {},
): HighlightJurorVote {
  return {
    position,
    candidateKey: candidate.candidateKey,
    candidateId: candidate.id,
    hook: score,
    payoff: score,
    standalone: score,
    categoryFit: score,
    category: null,
    keep: true,
    why: '',
    flags: [],
    betterStartMs: null,
    betterEndMs: null,
    framesSupport: null,
    duplicateOfKey: null,
    evidenceMs: [],
    ...overrides,
  };
}

/** One judge reply item as a model would send it. */
export function replyItem(candidateId: string, overrides: Record<string, unknown> = {}): object {
  return {
    candidateId,
    hook: 8,
    payoff: 8,
    standalone: 8,
    categoryFit: 8,
    category: 'FUNNY',
    keep: true,
    why: 'A clear joke that lands with the room',
    ...overrides,
  };
}
