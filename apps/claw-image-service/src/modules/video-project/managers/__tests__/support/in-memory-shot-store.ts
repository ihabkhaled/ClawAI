import { type Mock, vi } from 'vitest';

import {
  VideoProjectStatus,
  type VideoShot,
  VideoShotKind,
  VideoShotStatus,
} from '../../../../../generated/prisma';
import { VIDEO_MODEL_GROK_AUTO, VIDEO_PROVIDER_GROK } from '../../../../../common/constants';
import type { RunContext } from '../../../types/video-project-run.types';
import type { VideoProjectWithShots } from '../../../types/video-project-store.types';

export const FIXED_NOW = new Date('2026-12-24T12:00:00.000Z');

/** One filmed shot row as the repository stores it, on the first rung (Grok) unless the test says otherwise. */
export function filmedRow(overrides: Partial<VideoShot> = {}): VideoShot {
  return {
    id: 'row-1',
    projectId: 'p1',
    sceneId: 's1',
    kind: VideoShotKind.FILMED,
    status: VideoShotStatus.PENDING,
    position: 0,
    seconds: 5,
    rung: 0,
    remakes: 0,
    provider: VIDEO_PROVIDER_GROK,
    model: VIDEO_MODEL_GROK_AUTO,
    height: 720,
    prompt: 'a red fox runs',
    referenceFileIds: [],
    providerOperationId: null,
    holdReservationId: null,
    vendorCalledAt: null,
    outputFileId: null,
    errorCode: null,
    vendorCostMicroUsd: 0,
    createdAt: FIXED_NOW,
    ...overrides,
  } as VideoShot;
}

export const PLAN = {
  version: 1,
  look: 'FILMED',
  best: false,
  storyboard: {
    language: 'en',
    shots: [{ id: 's1', seconds: 5, prompt: 'a red fox runs', keepSound: false, say: 'hello' }],
  },
  units: { shots: [], pictures: [], voice: null, music: null },
  vendorLines: { s1: 100_000 },
  voiceText: null,
  musicPrompt: null,
};

/** The few store moves the shots manager makes, kept in memory with the real transition rules. */
type StoreMove =
  | 'claimShot'
  | 'markRunning'
  | 'setHold'
  | 'setProviderOperation'
  | 'markStored'
  | 'markFailed'
  | 'remake'
  | 'nextRung'
  | 'skip'
  | 'settleShot'
  | 'createDrawnFallback'
  | 'addVendorCost'
  | 'addPlatformCost'
  | 'countVendorShotsSince'
  | 'platformSpendMicroSince';

export interface InMemoryShotStore {
  rows: VideoShot[];
  store: Record<StoreMove, Mock>;
  platformCosts: number[];
  vendorCosts: number[];
}

export function inMemoryStore(initial: VideoShot[]): InMemoryShotStore {
  const rows = [...initial];
  const find = (id: string): VideoShot => {
    const row = rows.find((candidate) => candidate.id === id);
    if (row === undefined) throw new Error(`no row ${id}`);
    return row;
  };
  const move = (id: string, from: VideoShotStatus[], patch: Partial<VideoShot>): boolean => {
    const row = find(id);
    if (!from.includes(row.status)) return false;
    Object.assign(row, patch);
    return true;
  };
  const platformCosts: number[] = [];
  const vendorCosts: number[] = [];
  const store = {
    claimShot: vi.fn(async (id: string) =>
      move(id, [VideoShotStatus.PENDING], { status: VideoShotStatus.HELD }),
    ),
    markRunning: vi.fn(async (id: string, now: Date) =>
      move(id, [VideoShotStatus.HELD], { status: VideoShotStatus.RUNNING, vendorCalledAt: now }),
    ),
    setHold: vi.fn(async (id: string, reservationId: string) => {
      find(id).holdReservationId = reservationId;
    }),
    setProviderOperation: vi.fn(async (id: string, operationId: string) => {
      find(id).providerOperationId = operationId;
    }),
    markStored: vi.fn(
      async (
        id: string,
        data: { outputFileId: string; outputMs?: number; vendorCostMicroUsd: number },
      ) =>
        move(id, [VideoShotStatus.RUNNING], {
          status: VideoShotStatus.STORED,
          outputFileId: data.outputFileId,
          outputMs: data.outputMs ?? null,
          vendorCostMicroUsd: data.vendorCostMicroUsd,
        }),
    ),
    markFailed: vi.fn(async (id: string, code: string) =>
      move(id, [VideoShotStatus.HELD, VideoShotStatus.RUNNING, VideoShotStatus.STORED], {
        status: VideoShotStatus.FAILED,
        errorCode: code,
      }),
    ),
    remake: vi.fn(async (id: string, max: number) => {
      const row = find(id);
      if (row.remakes >= max) return false;
      Object.assign(row, {
        remakes: row.remakes + 1,
        status: VideoShotStatus.PENDING,
        providerOperationId: null,
        vendorCalledAt: null,
        holdReservationId: null,
        errorCode: null,
      });
      return true;
    }),
    nextRung: vi.fn(
      async (
        id: string,
        next: { rung: number; provider: string; model: string; height: number },
      ) => {
        Object.assign(find(id), {
          ...next,
          remakes: 0,
          status: VideoShotStatus.PENDING,
          providerOperationId: null,
          vendorCalledAt: null,
          holdReservationId: null,
          errorCode: null,
        });
        return true;
      },
    ),
    skip: vi.fn(async (id: string, code: string) => {
      Object.assign(find(id), { status: VideoShotStatus.SKIPPED, errorCode: code });
    }),
    settleShot: vi.fn(async (id: string) =>
      move(id, [VideoShotStatus.STORED], { status: VideoShotStatus.SETTLED }),
    ),
    createDrawnFallback: vi.fn(
      async (
        projectId: string,
        _userId: string,
        data: { sceneId: string; position: number; seconds: number; height: number | null },
      ) => {
        rows.push(
          filmedRow({
            id: `${data.sceneId}-drawn`,
            kind: VideoShotKind.DRAWN,
            sceneId: data.sceneId,
            projectId,
            seconds: data.seconds,
            provider: null,
            model: null,
          }),
        );
      },
    ),
    addVendorCost: vi.fn(async (_id: string, cost: number) => {
      vendorCosts.push(cost);
    }),
    addPlatformCost: vi.fn(async (_id: string, cost: number) => {
      platformCosts.push(cost);
    }),
    countVendorShotsSince: vi.fn(async () => 0),
    platformSpendMicroSince: vi.fn(async () => 0),
  };
  return { rows, store, platformCosts, vendorCosts };
}

/** A run context over the in-memory rows. `stopAfter` makes `check` answer STOP from that call on. */
export function runContext(rows: VideoShot[], options: { stopFromCall?: number } = {}): RunContext {
  let calls = 0;
  const project = (): Promise<VideoProjectWithShots> =>
    Promise.resolve({
      id: 'p1',
      userId: 'u1',
      status: VideoProjectStatus.RUNNING,
      spec: PLAN,
      shape: '16:9',
      height: 720,
      language: 'en',
      title: 'Fox',
      payer: 'CREDIT',
      shots: rows,
    } as unknown as VideoProjectWithShots);
  return {
    projectId: 'p1',
    userId: 'u1',
    owner: 'w1',
    settings: {
      parallelShots: 1,
      vendorClipsPerDay: 0,
      platformDailyCents: 10_000,
      remakesPerShot: 1,
      shotKeepDays: 7,
    },
    signal: new AbortController().signal,
    project,
    check: () => {
      calls += 1;
      const stop = options.stopFromCall !== undefined && calls >= options.stopFromCall;
      return Promise.resolve(stop ? 'STOP' : 'GO');
    },
    shouldEnd: () => Promise.resolve(false),
    leaseLost: () => false,
    assertHeld: () => undefined,
  } as unknown as RunContext;
}
