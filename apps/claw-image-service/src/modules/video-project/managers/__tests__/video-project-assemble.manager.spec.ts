import { type VideoShot, VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import type { RunContext } from '../../types/video-project-run.types';
import { VideoProjectAssembleManager } from '../video-project-assemble.manager';
import { filmedRow } from './support/in-memory-shot-store';

const BOARD = {
  language: 'en',
  shape: '16:9',
  characters: [],
  places: [],
  shots: [
    { id: 's1', seconds: 5, prompt: 'a fox runs', keepSound: false, say: 'The fox runs fast.' },
    { id: 's2', seconds: 5, prompt: 'a fox rests', keepSound: false, say: 'Then it rests.' },
  ],
};

const settled = (overrides: Partial<VideoShot>): VideoShot =>
  filmedRow({ status: VideoShotStatus.SETTLED, outputBytes: 9_000, outputMs: 5_000, ...overrides });

const clips = (): VideoShot[] => [
  settled({ id: 'c1', sceneId: 's1', outputFileId: 'clip-1' }),
  settled({ id: 'c2', sceneId: 's2', outputFileId: 'clip-2' }),
];
const voiceRow = (): VideoShot =>
  settled({
    id: 'v',
    kind: VideoShotKind.VOICE,
    sceneId: 'voice',
    outputFileId: 'voice-file',
    outputMs: 8_000,
  });
const musicRow = (): VideoShot =>
  settled({ id: 'm', kind: VideoShotKind.MUSIC, sceneId: 'music', outputFileId: 'music-file' });

function build(shots: VideoShot[], composeAnswers: Array<{ ok: boolean }> = [{ ok: true }]) {
  let attempts = 0;
  const answers = [...composeAnswers];
  const compose = {
    run: vi.fn(async (_input: { request: { kind: string; spec: Record<string, unknown> } }) => {
      const next = answers.shift() ?? { ok: true };
      return next.ok
        ? { ok: true, fileId: 'final-1', bytes: 50_000 }
        : { ok: false, stopped: false };
    }),
    stop: vi.fn(async () => undefined),
  };
  const store = {
    incrementAssembleAttempts: vi.fn(async () => {
      attempts += 1;
    }),
    setOutput: vi.fn(async () => undefined),
  };
  const ctx = {
    projectId: 'p1',
    userId: 'u1',
    owner: 'w1',
    settings: {
      assembleAttempts: 3,
      captionChars: 40,
      pollSeconds: 60,
      endCardSeconds: 3,
      fadeMs: 300,
    },
    signal: new AbortController().signal,
    project: () =>
      Promise.resolve({
        id: 'p1',
        userId: 'u1',
        outputFileId: null,
        assembleAttempts: attempts,
        spec: { version: 1, look: 'FILMED', best: false, storyboard: BOARD },
        shape: '16:9',
        height: 720,
        language: 'en',
        captions: true,
        targetSeconds: 10,
        shots,
      }),
    check: () => Promise.resolve('GO' as const),
    assertHeld: () => undefined,
  } as unknown as RunContext;
  const manager = new VideoProjectAssembleManager(store as never, compose as never);
  return { manager, compose, store, ctx };
}

describe('VideoProjectAssembleManager', () => {
  it('joins the clips with the voice track, the music track and captions made from the spoken lines', async () => {
    const { manager, compose, ctx } = build([...clips(), voiceRow(), musicRow()]);
    expect(await manager.run(ctx)).toEqual({ kind: 'OK', fileId: 'final-1' });
    const request = compose.run.mock.calls[0]?.[0].request;
    expect(request?.kind).toBe('assemble');
    expect(request?.spec).toMatchObject({ voiceAssetId: 'voice-file', musicAssetId: 'music-file' });
    const captions = request?.spec['captions'] as Array<{ text: string; endMs: number }>;
    expect(captions.length).toBeGreaterThan(0);
    expect(captions.map((cue) => cue.text).join(' ')).toContain('The fox runs fast.');
    // The cues stay inside the real length of the voice.
    expect(Math.max(...captions.map((cue) => cue.endMs))).toBeLessThanOrEqual(8_000);
  });

  it('has no voice, no music and no captions when the voice could not be made, and still finishes', async () => {
    const { manager, compose, ctx } = build(clips());
    expect(await manager.run(ctx)).toEqual({ kind: 'OK', fileId: 'final-1' });
    const spec = compose.run.mock.calls[0]?.[0].request.spec;
    expect(spec).not.toHaveProperty('voiceAssetId');
    expect(spec).not.toHaveProperty('musicAssetId');
    expect(spec?.['captions']).toEqual([]);
  });

  it('tries a failed join again from the same stored clips, and asks for no new clip', async () => {
    const { manager, compose, store, ctx } = build(clips(), [{ ok: false }, { ok: true }]);
    expect(await manager.run(ctx)).toEqual({ kind: 'OK', fileId: 'final-1' });
    expect(compose.run).toHaveBeenCalledTimes(2);
    expect(store.incrementAssembleAttempts).toHaveBeenCalledTimes(2);
    const used = compose.run.mock.calls.map(
      (call) => (call[0].request.spec['clips'] as Array<{ assetId: string }>)[0]?.assetId,
    );
    expect(used).toEqual(['clip-1', 'clip-1']);
  });

  it('gives up after the set number of join tries', async () => {
    const { manager, compose, ctx } = build(clips(), [{ ok: false }, { ok: false }, { ok: false }]);
    expect(await manager.run(ctx)).toEqual({ kind: 'FAILED', code: 'ASSEMBLE_FAILED' });
    expect(compose.run).toHaveBeenCalledTimes(3);
  });

  it('ends with a clear code, and joins nothing, when a scene has no clip at all', async () => {
    const { manager, compose, ctx } = build([clips()[0] as VideoShot]);
    expect(await manager.run(ctx)).toEqual({ kind: 'FAILED', code: 'SCENE_UNAVAILABLE' });
    expect(compose.run).not.toHaveBeenCalled();
  });
});
