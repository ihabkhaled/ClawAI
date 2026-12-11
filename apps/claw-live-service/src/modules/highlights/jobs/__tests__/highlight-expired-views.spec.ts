import { describe, expect, it, vi } from 'vitest';

import { HighlightClipService } from '../services/highlight-clip.service';
import type { HighlightClipRow } from '../types/highlight-clip-records.types';
import type { HighlightJobDetailRow } from '../types/highlight-job-records.types';
import { toHighlightClipView } from '../utilities/highlight-clip-view.utility';
import {
  toHighlightJobDetail,
  toHighlightJobSummary,
} from '../utilities/highlight-job-view.utility';

// ADR-249: from the deadline on, no read returns a result, whether or not the wipe has run yet.

const FINISHED = new Date('2026-12-01T10:00:00.000Z');
const DEADLINE = new Date('2026-12-01T12:00:00.000Z');
const BEFORE = new Date(DEADLINE.getTime() - 1);

function clipRow(job: Record<string, unknown> = {}): HighlightClipRow {
  return {
    id: 'c1',
    jobId: 'j1',
    rank: 1,
    status: 'READY',
    startMs: 0,
    endMs: 30_000,
    category: 'CLUTCH',
    language: 'en',
    title: 'The secret winning play',
    description: 'A generated description',
    tags: 'alpha,beta',
    copyVersion: 1,
    editedByUser: false,
    explanation: {
      reason: 'A generated reason',
      evidence: [],
      proposedBy: 1,
      jurorCount: 3,
      agreement: null,
      boundary: null,
      verification: null,
      flags: [],
    },
    renditions: [
      {
        id: 'r1',
        aspect: 'PORTRAIT',
        renderVersion: 1,
        status: 'READY',
        width: 720,
        height: 1280,
        sizeBytes: 10n,
        durationMs: 30_000,
        thumbnailAssetId: 't1',
        errorCode: null,
      },
    ],
    edits: [],
    candidate: {
      finalScore: 80,
      votes: [{ modelPosition: 0, score: 80, category: null, comment: 'A generated comment' }],
    },
    job: {
      clipsExpireAt: DEADLINE,
      resultsWipedAt: null,
      models: [{ position: 0, provider: 'p', model: 'm' }],
      ...job,
    },
  } as unknown as HighlightClipRow;
}

function jobRow(extra: Record<string, unknown> = {}): HighlightJobDetailRow {
  return {
    id: 'j1',
    status: 'COMPLETED',
    planSlug: 'pro',
    currentStage: null,
    progressPercent: 100,
    title: 'Source title',
    platform: 'VIMEO',
    watchUrl: 'https://vimeo.com/1',
    durationMs: 600_000,
    aspect: 'PORTRAIT',
    clipCount: 3,
    _count: { clips: 3 },
    chargedMicroUsd: 5n,
    approvedMaxMicroUsd: 9n,
    pauseReason: null,
    failureCode: null,
    createdAt: FINISHED,
    startedAt: FINISHED,
    finishedAt: FINISHED,
    sourceExpiresAt: DEADLINE,
    clipsExpireAt: DEADLINE,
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
    models: [],
    policyVersion: 1,
    estimateLowMicroUsd: 1n,
    estimateHighMicroUsd: 2n,
    stageRuns: [],
    researchNotes: [
      { query: 'q', title: 'A found page', snippet: 's', host: 'h.example', url: null },
    ],
    ...extra,
  } as unknown as HighlightJobDetailRow;
}

const FACTS = {
  rightsAttested: false,
  walletChargeMicroUsd: 0,
  youtubeUpload: 'AVAILABLE',
} as never;

describe('a clip as its owner reads it', () => {
  it('is whole one millisecond before the deadline', () => {
    const view = toHighlightClipView(clipRow(), [], BEFORE);
    expect(view).toMatchObject({
      status: 'READY',
      title: 'The secret winning play',
      expiresAt: DEADLINE.toISOString(),
    });
    expect(view.renditions).toHaveLength(1);
    expect(view.explanation?.reason).toBe('A generated reason');
  });

  it.each([
    ['at the deadline', {}, DEADLINE],
    ['once wiped', { resultsWipedAt: DEADLINE }, BEFORE],
  ])('carries no result %s, although the row still has one', (_name, job, now) => {
    const view = toHighlightClipView(clipRow(job), [], now);
    expect(view).toMatchObject({
      status: 'EXPIRED',
      title: '',
      description: '',
      tags: '',
      score: null,
      explanation: null,
      renditions: [],
    });
    expect(JSON.stringify(view)).not.toMatch(/generated|winning|alpha/u);
  });
});

describe('a job as its owner reads it', () => {
  it('is not expired before the deadline and is at it, keeping its record', () => {
    expect(toHighlightJobSummary(jobRow(), 0, BEFORE).resultsExpired).toBe(false);
    expect(toHighlightJobSummary(jobRow(), 0, DEADLINE)).toMatchObject({
      resultsExpired: true,
      clipsExpireAt: DEADLINE.toISOString(),
      chargedMicroUsd: 5,
      walletChargeMicroUsd: 0,
      title: 'Source title',
    });
  });

  it('shows the research notes only while the results live', () => {
    expect(toHighlightJobDetail(jobRow(), FACTS, BEFORE).researchNotes).toHaveLength(1);
    expect(toHighlightJobDetail(jobRow(), FACTS, DEADLINE).researchNotes).toEqual([]);
  });
});

describe('editing a clip', () => {
  function service(row: HighlightClipRow) {
    const clips = {
      findOwned: vi.fn().mockResolvedValue(row),
      updateText: vi.fn().mockResolvedValue(true),
      listPublications: vi.fn().mockResolvedValue([]),
      markDeleted: vi.fn().mockResolvedValue([]),
    };
    const updates = { clipUpdated: vi.fn() };
    return { clips, service: new HighlightClipService(clips as never, updates as never) };
  }

  it('is refused from the deadline on and writes nothing', async () => {
    const { clips, service: expired } = service(clipRow({ clipsExpireAt: new Date(0) }));
    await expect(
      expired.update('u1', 'c1', { copyVersion: 1, title: 'New' }),
    ).rejects.toMatchObject({ code: 'HIGHLIGHT_RESULTS_EXPIRED' });
    expect(clips.updateText).not.toHaveBeenCalled();
  });

  it('still lets the owner delete an expired clip', async () => {
    const { clips, service: expired } = service(clipRow({ clipsExpireAt: new Date(0) }));
    await expired.remove('u1', 'c1');
    expect(clips.markDeleted).toHaveBeenCalled();
  });
});
