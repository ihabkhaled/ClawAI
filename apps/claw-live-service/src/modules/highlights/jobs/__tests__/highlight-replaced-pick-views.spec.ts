import { describe, expect, it } from 'vitest';

import type { HighlightClipRow } from '../types/highlight-clip-records.types';
import type { HighlightJobDetailRow } from '../types/highlight-job-records.types';
import { toHighlightClipView } from '../utilities/highlight-clip-view.utility';
import { toHighlightJobDetail } from '../utilities/highlight-job-view.utility';

// ADR-255: the "Judged by" list and the votes show the model that really answered, and a replaced
// pick says which model it replaced.

const NOW = new Date('2026-12-02T10:00:00.000Z');

function job(models: object[], pickReplacements: object[]): HighlightJobDetailRow {
  return {
    id: 'j1',
    status: 'COMPLETED',
    planSlug: 'free',
    currentStage: null,
    progressPercent: 100,
    title: null,
    platform: 'VIMEO',
    watchUrl: 'https://vimeo.com/1',
    durationMs: 600_000,
    aspect: 'PORTRAIT',
    clipCount: 3,
    _count: { clips: 3 },
    chargedMicroUsd: 0n,
    approvedMaxMicroUsd: 0n,
    pauseReason: null,
    failureCode: null,
    createdAt: NOW,
    startedAt: NOW,
    finishedAt: NOW,
    sourceExpiresAt: null,
    clipsExpireAt: new Date(NOW.getTime() + 7_200_000),
    resultsWipedAt: null,
    outputLanguage: 'en',
    clipMinMs: 20_000,
    clipMaxMs: 60_000,
    categories: [],
    userNote: null,
    publishDefaults: {},
    visibility: 'PRIVATE',
    autoUpload: false,
    youtubeAccountId: null,
    models,
    pickReplacements,
    policyVersion: 1,
    estimateLowMicroUsd: 1n,
    estimateHighMicroUsd: 2n,
    stageRuns: [],
    researchNotes: [],
  } as unknown as HighlightJobDetailRow;
}

const FACTS = {
  rightsAttested: false,
  walletChargeMicroUsd: 0,
  youtubeUpload: 'AVAILABLE',
} as never;

const replacement = (
  position: number,
  sequence: number,
  provider: string,
  model: string,
): object => ({
  position,
  sequence,
  provider,
  model,
  supportsVision: sequence === 2,
});

describe('the job view shows the model that answers for each pick', () => {
  const picks = [
    { position: 0, provider: 'A', model: 'lead', supportsVision: false },
    { position: 1, provider: 'P', model: 'pick', supportsVision: false },
  ];

  it('is the pick itself when nothing was replaced', () => {
    expect(toHighlightJobDetail(job(picks, []), FACTS, NOW).models).toEqual(picks);
  });

  it('shows the replacement, and the pick it replaced', () => {
    const view = toHighlightJobDetail(job(picks, [replacement(1, 1, 'Q', 'stand-in')]), FACTS, NOW);

    expect(view.models).toEqual([
      picks[0],
      {
        position: 1,
        provider: 'Q',
        model: 'stand-in',
        supportsVision: false,
        replacedFrom: { provider: 'P', model: 'pick' },
      },
    ]);
  });

  it('shows the latest of two replacements and still names the pick the user chose', () => {
    const view = toHighlightJobDetail(
      job(picks, [replacement(1, 1, 'Q', 'first'), replacement(1, 2, 'R', 'second')]),
      FACTS,
      NOW,
    );

    expect(view.models.at(1)).toMatchObject({
      provider: 'R',
      model: 'second',
      replacedFrom: { provider: 'P', model: 'pick' },
    });
  });
});

describe('a clip’s votes name the model that gave each vote', () => {
  it('a vote given by a replacement says so; the others name the pick', () => {
    const row = {
      id: 'c1',
      jobId: 'j1',
      rank: 1,
      status: 'READY',
      startMs: 0,
      endMs: 30_000,
      category: 'CLUTCH',
      language: 'en',
      title: 'T',
      description: 'D',
      tags: '',
      copyVersion: 1,
      editedByUser: false,
      explanation: {
        reason: 'r',
        evidence: [],
        proposedBy: 2,
        jurorCount: 2,
        agreement: null,
        boundary: null,
        verification: null,
        flags: [],
      },
      renditions: [],
      edits: [],
      candidate: {
        finalScore: 80,
        votes: [
          { modelPosition: 0, score: 80, category: null, comment: null, details: {} },
          {
            modelPosition: 1,
            score: 70,
            category: null,
            comment: null,
            details: { answeredBy: { provider: 'Q', model: 'stand-in' } },
          },
          { modelPosition: 2, score: 60, category: null, comment: null, details: null },
        ],
      },
      job: {
        clipsExpireAt: new Date(NOW.getTime() + 7_200_000),
        resultsWipedAt: null,
        models: [
          { position: 0, provider: 'A', model: 'lead' },
          { position: 1, provider: 'P', model: 'pick' },
          { position: 2, provider: 'B', model: 'other' },
        ],
      },
    } as unknown as HighlightClipRow;

    const votes = toHighlightClipView(row, [], NOW).explanation?.votes ?? [];

    expect(votes.map((vote) => [vote.position, vote.provider, vote.model])).toEqual([
      [0, 'A', 'lead'],
      [1, 'Q', 'stand-in'],
      [2, 'B', 'other'],
    ]);
  });
});
