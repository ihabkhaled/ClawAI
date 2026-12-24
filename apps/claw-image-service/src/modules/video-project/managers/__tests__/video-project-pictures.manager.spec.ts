import { MotionSceneKind, type MotionSpec } from '@claw/shared-convert';

import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import { CreditVideoMoneyClient } from '../../clients/credit-video-money.client';
import type { RunContext } from '../../types/video-project-run.types';
import {
  buildMotionSpec,
  pictureLengthMs,
} from '../../utilities/video-project-compose-spec.utility';
import { buildPlan, pictureScenes } from '../../utilities/video-project-plan.utility';
import { chargedRequestIds } from '../../utilities/video-project-units.utility';
import { VideoProjectAudioManager } from '../video-project-audio.manager';
import { VideoProjectFinisherManager } from '../video-project-finisher.manager';
import { VideoProjectPicturesManager } from '../video-project-pictures.manager';
import { filmedRow, FIXED_NOW, inMemoryStore, runContext } from './support/in-memory-shot-store';

const BOARD = {
  version: 1,
  shape: '16:9',
  height: 720,
  fps: 30,
  style: 'clean',
  language: 'en',
  scenes: [
    { id: 's1', seconds: 4, kind: 'title', heading: 'Foxes', move: 'fade' },
    { id: 's2', seconds: 6, kind: 'text', body: 'They hunt at night.', move: 'fade' },
  ],
  captions: false,
} as unknown as MotionSpec;

const picture = (overrides: Partial<VideoShot> = {}): VideoShot =>
  filmedRow({ id: 'pic-row', kind: VideoShotKind.PICTURE, sceneId: 's2', ...overrides });

function build(row: VideoShot, outcome: unknown, quotedNow = 24_000) {
  const memory = inMemoryStore([row]);
  const pictures = {
    make: vi.fn(async () => outcome),
    settle: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };
  const money = {
    quote: vi.fn(async () => ({ ok: true, priceMicroUsd: quotedNow, lines: [] })),
  };
  const manager = new VideoProjectPicturesManager(
    memory.store as never,
    () => FIXED_NOW,
    pictures as never,
    money as never,
  );
  const base = runContext(memory.rows);
  const spec = { look: 'DRAWN', storyboard: BOARD, vendorLines: { 'picture:s2': 24_000 } };
  const ctx = {
    ...base,
    project: () => base.project().then((project) => ({ ...project, spec })),
  } as unknown as RunContext;
  return { ...memory, manager, pictures, ctx };
}

const planFor = (pictures: boolean) =>
  buildPlan({
    look: 'DRAWN',
    best: false,
    board: BOARD,
    wantedHeight: 720,
    voice: false,
    music: false,
    pictures: pictures ? 4 : 0,
    language: 'en',
  });

describe('pictures of a drawn video', () => {
  it('plans one picture for each plain text scene, and none when they are off', () => {
    const on = planFor(true);
    expect(on.rows.map((row) => [row.kind, row.sceneId])).toEqual([[VideoShotKind.PICTURE, 's2']]);
    expect(on.plan.units.pictures).toEqual([{ ref: 'picture:s2', count: 1 }]);
    expect(planFor(false).plan.units.pictures).toEqual([]);
  });

  it('quotes a picture under the connector name, never the adapter name', async () => {
    const meter = {
      quoteMedia: vi.fn(async (_items: unknown) => ({
        items: [{ status: 'PRICED', chargeMicroUsd: 24_000 }],
        totalMicroUsd: 24_000,
      })),
    };
    const client = new CreditVideoMoneyClient(meter as never, {} as never, {} as never);
    await client.quote({ userId: 'u1', units: planFor(true).plan.units });
    expect(meter.quoteMedia).toHaveBeenCalledWith([
      { provider: 'GROK', model: 'grok-imagine-image', imageUnits: 1 },
    ]);
  });

  it('keeps the picture, books its hold once and hands it to the drawing step', async () => {
    const { manager, ctx, rows, pictures } = build(picture(), {
      kind: 'MADE',
      fileId: 'pic-file',
      bytes: 0,
    });
    await manager.run(ctx);
    expect(pictures.settle).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ status: VideoShotStatus.SETTLED, outputFileId: 'pic-file' });
    expect(chargedRequestIds(rows)).toEqual(['video-picture:pic-row']);
    const spec = buildMotionSpec({
      board: BOARD,
      wantedHeight: 720,
      voiceFileId: null,
      musicFileId: null,
      captions: false,
      endCard: false,
      endCardSeconds: 3,
      pictures: new Map([['s2', 'pic-file']]),
    });
    expect(spec.scenes[1]).toMatchObject({
      kind: MotionSceneKind.PictureText,
      assetId: 'pic-file',
    });
  });

  it('draws the scene without a picture that failed, and books nothing', async () => {
    const { manager, ctx, rows, pictures, vendorCosts } = build(picture(), {
      kind: 'UNAVAILABLE',
      reason: 'PICTURE_FAILED',
    });
    await manager.run(ctx);
    expect(pictures.settle).not.toHaveBeenCalled();
    expect(vendorCosts).toEqual([]);
    expect(rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
    expect(chargedRequestIds(rows)).toEqual([]);
  });
});

describe('the picture cap and price', () => {
  it('plans no more pictures than the admin number', () => {
    const board = {
      ...BOARD,
      scenes: ['a', 'b', 'c'].map((id) => ({ id, seconds: 4, kind: 'text', body: id })),
    } as unknown as MotionSpec;
    expect(pictureScenes(board, 2).map((scene) => scene.id)).toEqual(['a', 'b']);
    expect(pictureScenes(board, 0)).toEqual([]);
  });

  it('never buys a picture that now costs more than the accepted price', async () => {
    const { manager, ctx, rows, pictures } = build(picture(), { kind: 'MADE' }, 24_001);
    await manager.run(ctx);
    expect(pictures.make).not.toHaveBeenCalled();
    expect(rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
  });
});

describe('the end of a project with a picture, voice or music still open', () => {
  function endOf(row: VideoShot) {
    const memory = inMemoryStore([row]);
    const store = {
      ...memory.store,
      finish: vi.fn(async () => true),
      recordRefund: vi.fn(async () => true),
    };
    const maker = { settle: vi.fn(async () => undefined), release: vi.fn(async () => undefined) };
    const booker = {
      book: vi.fn(async (projectId: string, shot: VideoShot) => {
        await memory.store.settleShot(shot.id, projectId, 0, 0);
      }),
    };
    const finisher = new VideoProjectFinisherManager(
      store as never,
      {} as never,
      () => FIXED_NOW,
      booker as never,
      maker as never,
      maker as never,
      maker as never,
    );
    return { memory, maker, finisher };
  }

  it.each([VideoShotKind.PICTURE, VideoShotKind.VOICE, VideoShotKind.MUSIC])(
    'a Stop finalizes the hold of a stored %s before its row closes',
    async (kind) => {
      const row = picture({
        kind,
        status: VideoShotStatus.STORED,
        holdReservationId: 'res-1',
        outputFileId: 'f1',
      });
      const { memory, maker, finisher } = endOf(row);
      await finisher.stop(runContext(memory.rows));
      expect(maker.settle).toHaveBeenCalledWith(
        expect.objectContaining({ requestId: 'pic-row', reservationId: 'res-1' }),
      );
      expect(memory.rows[0]?.status).toBe(VideoShotStatus.SETTLED);
    },
  );

  it('gives back the hold of a picture whose worker died in the middle of the call', async () => {
    const row = picture({ status: VideoShotStatus.RUNNING, holdReservationId: 'res-1' });
    const { memory, maker, finisher } = endOf(row);
    await finisher.stop(runContext(memory.rows));
    expect(maker.release).toHaveBeenCalledWith('pic-row', 'res-1');
    expect(memory.rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
  });
});

describe('a voice longer than the picture', () => {
  it('is still left out when the worker restarted after storing it', async () => {
    const row = filmedRow({
      id: 'voice-row',
      kind: VideoShotKind.VOICE,
      sceneId: 'voice',
      status: VideoShotStatus.STORED,
      outputMs: 14_000,
      holdReservationId: 'res-v',
    });
    const memory = inMemoryStore([row]);
    const base = runContext(memory.rows);
    const spec = { look: 'DRAWN', storyboard: BOARD, voiceText: 'long', vendorLines: {} };
    const ctx = {
      ...base,
      project: () => base.project().then((project) => ({ ...project, spec })),
    } as unknown as RunContext;
    const voice = { settle: vi.fn(async () => undefined), release: vi.fn(async () => undefined) };
    await new VideoProjectAudioManager(
      memory.store as never,
      () => FIXED_NOW,
      voice as never,
    ).makeVoice(ctx);
    expect(voice.settle).not.toHaveBeenCalled();
    expect(voice.release).toHaveBeenCalledWith('voice-row', 'res-v');
    expect(memory.rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
  });

  it('is left out and given back, so the join is not refused', async () => {
    const voiceRow = filmedRow({ id: 'voice-row', kind: VideoShotKind.VOICE, sceneId: 'voice' });
    const memory = inMemoryStore([voiceRow]);
    const spec = {
      look: 'DRAWN',
      storyboard: BOARD,
      voiceText: 'long words',
      units: { voice: { ref: 'voice', characters: 10 } },
      vendorLines: { voice: 10_000 },
    };
    const base = runContext(memory.rows);
    const ctx = {
      ...base,
      shouldEnd: () => Promise.resolve(false),
      project: () => base.project().then((project) => ({ ...project, spec })),
    } as unknown as RunContext;
    const voice = {
      speak: vi.fn(async () => ({
        kind: 'MADE',
        audio: { fileId: 'a', bytes: 1, ms: 14_000, vendorMicroUsd: null },
      })),
      settle: vi.fn(async () => undefined),
      release: vi.fn(async () => undefined),
    };
    const audio = new VideoProjectAudioManager(
      memory.store as never,
      () => FIXED_NOW,
      voice as never,
    );
    expect(pictureLengthMs({ spec, shots: memory.rows } as never)).toBe(10_000);
    await audio.makeVoice(ctx);
    expect(voice.release).toHaveBeenCalledTimes(1);
    expect(voice.settle).not.toHaveBeenCalled();
    expect(memory.rows[0]).toMatchObject({
      status: VideoShotStatus.SKIPPED,
      errorCode: 'VOICE_TOO_LONG',
    });
  });
});

describe('refund of an undelivered video', () => {
  it('names the voice and music holds too, not only the clips', async () => {
    const rows = [
      filmedRow({
        id: 'v',
        kind: VideoShotKind.VOICE,
        sceneId: 'voice',
        status: VideoShotStatus.SETTLED,
        vendorCalledAt: FIXED_NOW,
      }),
    ];
    const memory = inMemoryStore(rows);
    const store = {
      ...memory.store,
      finish: vi.fn(async () => true),
      recordRefund: vi.fn(async () => true),
    };
    const money = {
      refundHolds: vi.fn(async () => ({ pending: false, refundedMicroUsd: 1 })),
    };
    const maker = { holdRequestIds: (id: string) => [`video-voice:${id}:xai:grok-tts`] };
    const finisher = new VideoProjectFinisherManager(
      store as never,
      money as never,
      () => FIXED_NOW,
      {} as never,
      maker as never,
    );
    await finisher.noVideo(runContext(rows), 'ASSEMBLE_FAILED');
    expect(money.refundHolds).toHaveBeenCalledWith(
      expect.objectContaining({ requestIds: ['video-voice:v:xai:grok-tts'] }),
    );
  });
});

describe('a picture at the monthly plan limit', () => {
  it('keeps the code and asks for no further picture', async () => {
    const { manager, ctx, rows, pictures } = build(picture(), {
      kind: 'UNAVAILABLE',
      reason: 'PROVIDER_COST_BUDGET_EXCEEDED',
    });
    await manager.run(ctx);
    expect(pictures.make).toHaveBeenCalledTimes(1);
    expect(rows[0]?.errorCode).toBe('PROVIDER_COST_BUDGET_EXCEEDED');
  });
});
