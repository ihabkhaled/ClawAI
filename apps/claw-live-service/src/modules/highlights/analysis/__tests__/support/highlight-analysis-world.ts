// TRANSCRIBE and OBSERVE wired around fake media, model and charge ports. Files are real, in
// a temporary directory; nothing runs ffmpeg and nothing calls a model.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import {
  HighlightAspect,
  HighlightCategory,
  type HighlightStage,
  HighlightVisibility,
  Locale,
} from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import { HighlightAssetKind, LivePlatform } from '../../../../../generated/prisma';
import type { HighlightFixedCharge } from '../../../contracts/types/highlight-charge.types';
import type { HighlightPlatformModelRequest } from '../../../contracts/types/highlight-model.types';
import type { HighlightSignalSecond } from '../../../contracts/types/highlight-signal.types';
import type { StageContext, WorkUnit } from '../../../contracts/types/highlight-stage.types';
import { HighlightAssetManager } from '../../managers/highlight-asset.manager';
import { HighlightObserveManager } from '../../managers/highlight-observe.manager';
import { HighlightSheetViewerManager } from '../../managers/highlight-sheet-viewer.manager';
import { HighlightTranscribeManager } from '../../managers/highlight-transcribe.manager';
import { HighlightWordTimingManager } from '../../managers/highlight-word-timing.manager';
import { HighlightAnalysisRepository } from '../../repositories/highlight-analysis.repository';
import { HighlightAnalysisPortsService } from '../../services/highlight-analysis-ports.service';
import { HighlightAnalysisFakeDb } from './highlight-analysis-fake-db';
import { fakeCharge, fakeModels, fakeTool, fakeWorkspace } from './highlight-analysis-fakes';
import { HighlightMemoryFiles } from './highlight-memory-files';

export const JOB_ID = 'job-analysis-1';
export const MEMORY_ROOT = join('/', 'highlight-spec');
export const PRICE_PER_MINUTE = 12_000;
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
export const CANARY_URL = 'https://canary.attacker.test/steal?token=1';

export function signalSecond(
  second: number,
  overrides: Partial<HighlightSignalSecond> = {},
): HighlightSignalSecond {
  return {
    second,
    loudnessLufs: -23,
    motion: 4,
    cuts: 0,
    frozen: false,
    black: false,
    silent: false,
    speech: null,
    ...overrides,
  };
}

/**
 * What media's SCAN leaves behind for one 300 second bucket: its signals, its sweep sheets on
 * disk with their asset rows, and the finished unit whose result lists each sheet.
 */
export function addScannedBucket(
  db: HighlightAnalysisFakeDb,
  files: HighlightMemoryFiles,
  index: number,
  durationMs: number,
): void {
  const startMs = index * 300_000;
  const endMs = Math.min(startMs + 300_000, durationMs);
  const folder = `work/${JOB_ID}/sheets-${String(index)}`;
  const sheets = [];
  for (let sheet = 0; startMs + sheet * 16_000 < endMs; sheet += 1) {
    const relativePath = `${folder}/sheet-${String(sheet).padStart(5, '0')}.jpg`;
    files.stored.set(join(MEMORY_ROOT, relativePath), JPEG);
    db.insert('highlightAsset', {
      jobId: JOB_ID,
      kind: HighlightAssetKind.FRAMES,
      relativePath,
      bytes: BigInt(JPEG.length),
      sha256: 'sheet',
    });
    const from = startMs + sheet * 16_000;
    sheets.push({
      index: sheet,
      startMs: from,
      endMs: Math.min(from + 16_000, endMs),
      relativePath,
      bytes: String(JPEG.length),
      sha256: 'sheet',
    });
  }
  const first = startMs / 1_000;
  const signals = Array.from({ length: Math.ceil(endMs / 1_000) - first }, (_, at) =>
    signalSecond(first + at),
  );
  db.insert('highlightSignalBucket', {
    jobId: JOB_ID,
    bucketIndex: index,
    data: { startSecond: first, seconds: signals },
  });
  db.insert('highlightWorkUnit', {
    jobId: JOB_ID,
    stage: 'SCAN',
    unitKey: `bucket:${String(index)}`,
    status: 'DONE',
    result: { bucketIndex: index, startSecond: first, signals, sheets },
  });
}

export function stageContext(overrides: Record<string, unknown> = {}): StageContext {
  return {
    lease: { jobId: JOB_ID, generation: 3, owner: 'spec' },
    job: {
      id: JOB_ID,
      userId: 'user-1',
      planSlug: 'pro',
      policyVersion: 7,
      sourceUrl: CANARY_URL,
      sourceIdentity: 'example:1',
      platform: LivePlatform.YOUTUBE,
      watchUrl: CANARY_URL,
      title: 'A match',
      durationMs: 600_000,
      outputLanguage: Locale.EN,
      aspect: HighlightAspect.PORTRAIT,
      clipCount: 3,
      clipMinMs: 20_000,
      clipMaxMs: 60_000,
      categories: [HighlightCategory.FUNNY],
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
      approvedMaxMicroUsd: 5_000_000n,
      picks: [],
      contextBrief: null,
      sourceExpiresAt: null,
      createdAt: new Date(),
      ...overrides,
    },
    policy: { platformDailyBudgetMicroUsd: 1_000_000 } as never,
    plan: { priceMicroUsdPerSourceMinute: PRICE_PER_MINUTE } as never,
  } as StageContext;
}

export function workUnit(stage: HighlightStage, unitKey: string, input: unknown): WorkUnit {
  return { id: randomUUID(), stage, unitKey, phase: 0, attempts: 1, input: input as never };
}

/** The TRANSCRIBE and OBSERVE managers over fakes. */
export class AnalysisWorld {
  readonly db = new HighlightAnalysisFakeDb();
  readonly files = new HighlightMemoryFiles();
  readonly jobDirectory = join(MEMORY_ROOT, 'work', JOB_ID);
  readonly gone = new Set<string>();
  readonly charges: HighlightFixedCharge[] = [];
  readonly requests: HighlightPlatformModelRequest<unknown>[] = [];
  readonly answer = { reply: { summary: 'Players talk.', events: [] as unknown[] } };
  readonly workspace = fakeWorkspace(this.db, this.gone, MEMORY_ROOT, this.jobDirectory);
  readonly tool = fakeTool(this.files);
  readonly dues: bigint[] = [];
  readonly charge = fakeCharge(this.charges, this.dues);
  readonly models = fakeModels(this.requests, this.answer);
  readonly transcription: { transcribe: Mock } = { transcribe: vi.fn() };
  private readonly ports = new HighlightAnalysisPortsService(
    this.tool as never,
    this.workspace as never,
    this.charge as never,
    this.models as never,
  );
  private readonly repository = new HighlightAnalysisRepository(this.db.client);
  private readonly assets = new HighlightAssetManager(this.ports);
  /** The word aligner; it gives no times unless a spec makes it. */
  readonly aligner = {
    align: vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve(null)),
  };
  readonly transcribe = new HighlightTranscribeManager(
    this.ports,
    this.assets,
    this.files,
    this.transcription as never,
    this.repository,
    new HighlightWordTimingManager(this.aligner as never),
  );
  readonly observe = new HighlightObserveManager(
    this.ports,
    this.assets,
    new HighlightSheetViewerManager(this.ports, this.files),
    this.repository,
  );

  constructor() {
    this.db.insert('highlightAsset', {
      jobId: JOB_ID,
      kind: HighlightAssetKind.SOURCE,
      relativePath: `work/${JOB_ID}/source.mkv`,
      bytes: 18n,
      sha256: 'source',
    });
  }
}
