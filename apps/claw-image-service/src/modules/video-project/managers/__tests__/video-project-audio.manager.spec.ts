import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import type { RunContext } from '../../types/video-project-run.types';
import { VideoProjectAudioManager } from '../video-project-audio.manager';
import {
  filmedRow,
  FIXED_NOW,
  inMemoryStore,
  PLAN,
  runContext,
} from './support/in-memory-shot-store';

const MADE = {
  kind: 'MADE',
  audio: { fileId: 'audio-1', bytes: 4_000, ms: 6_000, vendorMicroUsd: 5_000 },
};

const voice = (overrides: Partial<VideoShot> = {}): VideoShot =>
  filmedRow({ id: 'voice-row', kind: VideoShotKind.VOICE, sceneId: 'voice', ...overrides });
const music = (overrides: Partial<VideoShot> = {}): VideoShot =>
  filmedRow({ id: 'music-row', kind: VideoShotKind.MUSIC, sceneId: 'music', ...overrides });

function build(rows: VideoShot[], speak: unknown = MADE, compose: unknown = MADE) {
  const memory = inMemoryStore(rows);
  const maker = (answer: unknown) => ({
    available: vi.fn(() => true),
    priceItem: vi.fn(),
    settle: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
    speak: vi.fn(async () => answer),
    compose: vi.fn(async () => answer),
  });
  const voiceMaker = maker(speak);
  const musicMaker = maker(compose);
  const manager = new VideoProjectAudioManager(
    memory.store as never,
    () => FIXED_NOW,
    voiceMaker as never,
    musicMaker as never,
  );
  const base = runContext(memory.rows);
  const spec = {
    ...PLAN,
    voiceText: 'The fox runs fast.',
    musicPrompt: 'calm piano',
    units: {
      shots: [],
      pictures: [],
      voice: { ref: 'voice', characters: 18 },
      music: { ref: 'music', units: 1 },
    },
    vendorLines: { voice: 10_000, music: 50_000 },
  };
  const ctx = {
    ...base,
    settings: { ...base.settings, musicMaxSeconds: 30 },
    shouldEnd: () => Promise.resolve(false),
    project: () =>
      base.project().then((project) => ({ ...project, spec, targetSeconds: 15, language: 'en' })),
  } as unknown as RunContext;
  return { ...memory, manager, voiceMaker, musicMaker, ctx };
}

describe('VideoProjectAudioManager', () => {
  it('makes the voice from the spoken text and books it once, after the file is kept', async () => {
    const { manager, ctx, rows, voiceMaker } = build([voice()]);
    await manager.makeVoice(ctx);
    expect(voiceMaker.speak).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'The fox runs fast.',
        language: 'en',
        requestId: 'voice-row',
      }),
    );
    expect(voiceMaker.settle).toHaveBeenCalledTimes(1);
    expect(voiceMaker.settle).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'voice-row', units: 18 }),
    );
    expect(rows[0]).toMatchObject({ status: VideoShotStatus.SETTLED, outputFileId: 'audio-1' });
  });

  it('makes the music as one piece no longer than the video or the music maximum', async () => {
    const { manager, ctx, rows, musicMaker } = build([music()]);
    await manager.makeMusic(ctx);
    expect(musicMaker.compose).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: 'calm piano', seconds: 15 }),
    );
    expect(musicMaker.settle).toHaveBeenCalledWith(expect.objectContaining({ units: 1 }));
    expect(rows[0]?.status).toBe(VideoShotStatus.SETTLED);
  });

  it('lets the video go on without a voice that could not be made: no booking, the row is skipped', async () => {
    const { manager, ctx, rows, voiceMaker } = build([voice()], {
      kind: 'UNAVAILABLE',
      reason: 'ALL_FAILED',
    });
    await manager.makeVoice(ctx);
    expect(voiceMaker.settle).not.toHaveBeenCalled();
    expect(rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
    expect(rows[0]?.errorCode).toBe('UNAVAILABLE');
  });

  it('never calls the maker again after a restart in the middle of a call: the hold goes back, the video goes on', async () => {
    const running = voice({ status: VideoShotStatus.RUNNING, holdReservationId: 'res-9' });
    const { manager, ctx, rows, voiceMaker } = build([running]);
    await manager.makeVoice(ctx);
    expect(voiceMaker.speak).not.toHaveBeenCalled();
    expect(voiceMaker.release).toHaveBeenCalledWith('voice-row', 'res-9');
    expect(rows[0]?.status).toBe(VideoShotStatus.SKIPPED);
  });

  it('books a kept voice that lost its booking in a restart, and calls nobody', async () => {
    const stored = voice({
      status: VideoShotStatus.STORED,
      outputFileId: 'audio-1',
      holdReservationId: 'res-2',
    });
    const { manager, ctx, rows, voiceMaker } = build([stored]);
    await manager.makeVoice(ctx);
    expect(voiceMaker.speak).not.toHaveBeenCalled();
    expect(voiceMaker.settle).toHaveBeenCalledTimes(1);
    expect(rows[0]?.status).toBe(VideoShotStatus.SETTLED);
  });
});
