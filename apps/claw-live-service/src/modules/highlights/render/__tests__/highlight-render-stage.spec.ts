import { writeFile } from 'node:fs/promises';

import {
  HighlightAspect,
  HighlightErrorCode,
  HighlightPauseReason,
  Locale,
} from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { UnitDoneOutcome, UnitOutcome } from '../../contracts/types/highlight-stage.types';
import { HighlightRenderResultKind } from '../enums/highlight-render-result-kind.enum';
import type { HighlightRenderedResult } from '../types/highlight-render.types';
import { HighlightRenderWorld } from './support/highlight-render-world';

const ffmpeg = vi.hoisted(() => ({
  runs: [] as string[][],
  exitCode: 0,
  /** Runs while "ffmpeg" is encoding. */
  during: undefined as (() => void) | undefined,
}));

vi.mock('../../../../common/utilities/process.utility', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    runBoundedProcess: async (
      _command: string,
      args: string[],
      options: { signal?: AbortSignal; onStderrLine?: (line: string) => void },
    ) => {
      ffmpeg.runs.push([...args]);
      options.signal?.throwIfAborted();
      const output = args.at(-1) ?? '';
      const encode = args.includes('libx264');
      if (encode) {
        options.onStderrLine?.('out_time_us=15000000');
        ffmpeg.during?.();
        options.signal?.throwIfAborted();
      }
      if (output !== '-' && ffmpeg.exitCode === 0) await writeFile(output, 'media bytes');
      return {
        exitCode: encode ? ffmpeg.exitCode : 0,
        stdout: Buffer.alloc(0),
        stderrTail:
          '{"input_i":"-23.0","input_tp":"-5.0","input_lra":"3.0","input_thresh":"-33.0","target_offset":"0.2"}',
      };
    },
  };
});

let world: HighlightRenderWorld;

beforeEach(async () => {
  ffmpeg.runs.length = 0;
  ffmpeg.exitCode = 0;
  ffmpeg.during = undefined;
  world = await HighlightRenderWorld.start();
});

afterEach(async () => {
  await world.stop();
});

const noProgress = (): void => undefined;

/** The words of a SubRip file in order: a six second sentence is two cues of three seconds. */
const srtWords = (srt: string): string =>
  srt
    .split('\n')
    .filter((line) => line.trim() !== '' && !/^\d+$/u.test(line) && !line.includes('-->'))
    .join(' ');

function run(
  aspect = 'PORTRAIT',
  signal = new AbortController().signal,
  progress: (fraction: number) => void = noProgress,
  context = world.context(),
): Promise<UnitOutcome> {
  return world.stage().runUnit(context, world.unit(aspect), signal, progress);
}

function rendered(outcome: UnitOutcome): HighlightRenderedResult {
  expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
  return (outcome as UnitDoneOutcome).result as unknown as HighlightRenderedResult;
}

async function persist(outcome: UnitOutcome, aspect = 'PORTRAIT'): Promise<void> {
  await world.stage().persist(world.tx, world.context(), world.unit(aspect), outcome);
}

describe('RENDER planning and registration', () => {
  it('plans one unit per live clip and shape, best clip first', async () => {
    world.addClip('clip3', 2);
    world.addClip('clip2', 1);
    world.addClip('gone', 3, 'DELETED');
    world.addClip('old', 4, 'EXPIRED');
    const units = await world.stage().plan(world.context());
    expect(units.map((unit) => unit.unitKey)).toEqual([
      'clip:clip1:PORTRAIT',
      'clip:clip1:LANDSCAPE',
      'clip:clip2:PORTRAIT',
      'clip:clip2:LANDSCAPE',
      'clip:clip3:PORTRAIT',
      'clip:clip3:LANDSCAPE',
    ]);
    await expect(
      world.stage().plan(world.context({ aspect: HighlightAspect.LANDSCAPE })),
    ).resolves.toHaveLength(3);
  });

  it('renders one at a time', () => {
    expect(world.stage().concurrency()).toBe(1);
  });
});

describe('one rendition', () => {
  it('renders, charges once, stores the files and leaves no work files', async () => {
    world.addSpeech('what a clutch round', 'en');
    const progress: number[] = [];
    const outcome = await run('PORTRAIT', undefined, (value) => progress.push(value));
    const result = rendered(outcome);
    const rendition = world.renditions.rows[0]!;

    expect(world.charges).toHaveLength(1);
    expect(world.charges[0]).toMatchObject({
      result: 'finalized',
      charge: {
        idempotencyKey: `hl:${String(rendition['id'])}:1`,
        jobId: 'job1',
        userId: 'alice',
        kind: 'RENDER',
        units: 1,
        amountMicroUsd: 30_000n,
        policyVersion: 4,
      },
    });
    expect(await world.storedFiles()).toEqual([
      `${result.renditionId}-g3.jpg`,
      `${result.renditionId}-g3.mp4`,
      `${result.renditionId}-g3.srt`,
    ]);
    expect(srtWords(await world.stored(`${result.renditionId}-g3.srt`))).toBe(
      'what a clutch round',
    );
    expect(await world.workLeftovers()).toEqual([]);
    expect(progress).toEqual([0.45, 0.95]);
    expect(world.clips.rows[0]!['status']).toBe('RENDERING');
    expect(rendition['status']).toBe('RENDERING');
    expect(world.frames).toEqual([expect.objectContaining({ type: 'clip.updated' })]);
    const encode = ffmpeg.runs.find((args) => args.includes('libx264'))!;
    expect(encode.at(-1)).toMatch(/video\.mp4\.part-3$/u);
    expect(encode.join(' ')).toContain('captions.ass:shaping=complex');
    expect(encode.join(' ')).toContain('measured_I=-23.00');
    expect(world.callsOf('hlc')).toHaveLength(0);
  });

  it('records the files and marks the rendition ready, and may do so twice', async () => {
    world.addSpeech('what a clutch round', 'en');
    const outcome = await run();
    await persist(outcome);
    await persist(outcome);

    expect(world.assets.rows).toHaveLength(3);
    for (const asset of world.assets.rows) {
      expect(asset).toMatchObject({ jobId: 'job1', producerStage: 'RENDER', expiresAt: null });
    }
    expect(world.renditions.rows[0]).toMatchObject({
      status: 'READY',
      width: 1080,
      height: 1920,
      durationMs: 30_000,
      videoAssetId: world.assets.rows[0]!['id'],
      spec: { layout: 'FIT_BLUR', fps: 30, loudnessNormalized: true, captionLanguage: 'en' },
    });
    expect(world.clips.rows[0]!['captions']).toMatchObject({ language: 'en', translated: false });
  });

  it('renders a clip without speech with no captions', async () => {
    const result = rendered(await run());
    expect(result.captionsFile).toBeNull();
    expect(ffmpeg.runs.flat().join(' ')).not.toContain('ass=');
  });

  it('charges the amount of the plan row, zero included', async () => {
    const context = world.context();
    context.plan.priceMicroUsdPerRendition = 0;
    rendered(await run('PORTRAIT', undefined, noProgress, context));
    expect(world.charges[0]!.charge.amountMicroUsd).toBe(0n);
  });
});

describe('captions in the job language', () => {
  it('translates other speech once for both shapes', async () => {
    world.addSpeech('فاز بالجولة الأخيرة', 'ar');
    world.translateWith(() => 'He won the last round');
    const first = await run('PORTRAIT');
    await persist(first);
    world.outputSize = { width: 1920, height: 1080 };
    const second = rendered(await run('LANDSCAPE'));

    expect(world.callsOf('hlc')).toHaveLength(1);
    expect(world.callsOf('hlk')).toHaveLength(1);
    expect(world.callsOf('hlc')[0]).toMatchObject({
      chain: 'TEXT',
      stage: 'RENDER',
      images: [],
    });
    expect(second.captions).toMatchObject({ language: 'en', translated: true });
    expect(srtWords(await world.stored(`${second.renditionId}-g3.srt`))).toBe(
      'He won the last round',
    );
  });

  it('burns the original speech and says so after three useless replies', async () => {
    world.addSpeech('he won the last round', 'en');
    world.translateWith((text) => text);
    const outcome = await run(
      'PORTRAIT',
      undefined,
      noProgress,
      world.context({ outputLanguage: Locale.AR }),
    );
    expect(world.callsOf('hlc')).toHaveLength(3);
    expect(outcome).toMatchObject({ degraded: true });
    expect(rendered(outcome).captions).toMatchObject({
      targetLanguage: 'ar',
      language: 'en',
      translated: false,
      translationFailed: true,
    });
  });

  it('still renders and charges, marked degraded, when the correction pass cannot be had', async () => {
    world.addSpeech('what a clutch round', 'en');
    world.invokePlatform.mockImplementation(async () => ({
      kind: HighlightModelResultKind.TRANSIENT,
      errorCode: HighlightErrorCode.HIGHLIGHT_RENDER_FAILED,
    }));
    const outcome = await run();

    expect(world.callsOf('hlk')).toHaveLength(2);
    expect(outcome).toMatchObject({ degraded: true });
    expect(rendered(outcome).captions).toMatchObject({
      correctionFailed: true,
      translationFailed: false,
    });
    expect(world.charges.map((entry) => entry.result)).toEqual(['finalized']);
    expect(ffmpeg.runs.find((args) => args.includes('libx264'))).toBeDefined();
  });

  it('pauses before anything is held when translation cannot be paid', async () => {
    world.addSpeech('فاز بالجولة', 'ar');
    world.invokePlatform.mockResolvedValue({
      kind: HighlightModelResultKind.PAUSED,
      reason: HighlightPauseReason.CREDITS,
    });
    await expect(run()).resolves.toEqual({
      kind: HighlightUnitOutcomeKind.PAUSE,
      reason: HighlightPauseReason.CREDITS,
    });
    expect(world.charges).toHaveLength(0);
    expect(ffmpeg.runs).toHaveLength(0);
  });
});

describe('a deleted clip is never revived or charged', () => {
  it('skips a clip removed before the unit ran', async () => {
    world.deleteClip('clip1');
    const outcome = await run();
    expect(outcome).toMatchObject({ result: { kind: HighlightRenderResultKind.SKIPPED } });
    expect(world.charges).toHaveLength(0);
    expect(ffmpeg.runs).toHaveLength(0);
    expect(world.renditions.rows).toHaveLength(0);
  });

  it('skips a rendition that was removed', async () => {
    world.renditions.add({
      id: 'dead',
      clipId: 'clip1',
      aspect: 'PORTRAIT',
      renderVersion: 1,
      status: 'DELETED',
    });
    await expect(run()).resolves.toMatchObject({
      result: { kind: HighlightRenderResultKind.SKIPPED },
    });
    expect(world.renditions.rows[0]!['status']).toBe('DELETED');
  });

  it('releases the hold and drops the files of a clip removed while it rendered', async () => {
    ffmpeg.during = () => world.deleteClip('clip1');
    const outcome = await run();
    expect(outcome).toMatchObject({ result: { kind: HighlightRenderResultKind.SKIPPED } });
    expect(world.charges.map((entry) => entry.result)).toEqual(['released']);
    expect(await world.storedFiles()).toEqual([]);
    expect(await world.workLeftovers()).toEqual([]);
  });

  it('records the files of a clip removed before persist as already due, and nothing else', async () => {
    world.addSpeech('what a round', 'en');
    const outcome = await run();
    world.deleteClip('clip1');
    await persist(outcome);
    expect(world.assets.rows).toHaveLength(3);
    for (const asset of world.assets.rows) expect(asset['expiresAt']).toBeInstanceOf(Date);
    expect(world.renditions.rows[0]!['status']).toBe('DELETED');
    expect(world.renditions.rows[0]!['videoAssetId']).toBeUndefined();
    expect(world.clips.rows[0]).toMatchObject({ status: 'DELETED', captions: null });
  });
});

describe('failures', () => {
  it('asks the engine to rebuild a missing source, without charging', async () => {
    world.sourceMissing = true;
    await expect(run()).resolves.toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
      rewindTo: 'ACQUIRE',
    });
    expect(world.charges).toHaveLength(0);
  });

  it('releases the hold when ffmpeg fails, and leaves nothing behind', async () => {
    ffmpeg.exitCode = 1;
    await expect(run()).rejects.toMatchObject({ code: HighlightErrorCode.HIGHLIGHT_RENDER_FAILED });
    expect(world.charges.map((entry) => entry.result)).toEqual(['released']);
    expect(await world.storedFiles()).toEqual([]);
    expect(await world.workLeftovers()).toEqual([]);
  });

  it.each([
    ['a cut-short file', () => (world.outputDurationMs = 21_000)],
    ['a file of the wrong size', () => (world.outputSize = { width: 640, height: 360 })],
  ])('never ships %s', async (_label, break_) => {
    break_();
    await expect(run()).rejects.toMatchObject({ code: HighlightErrorCode.HIGHLIGHT_RENDER_FAILED });
    expect(world.charges.map((entry) => entry.result)).toEqual(['released']);
    expect(await world.storedFiles()).toEqual([]);
  });

  it('stops at the abort signal, releases the hold and cleans up', async () => {
    const controller = new AbortController();
    ffmpeg.during = () => controller.abort();
    await expect(run('PORTRAIT', controller.signal)).rejects.toThrow(/abort/iu);
    expect(world.charges.map((entry) => entry.result)).toEqual(['released']);
    expect(await world.storedFiles()).toEqual([]);
    expect(await world.workLeftovers()).toEqual([]);
  });

  it('pauses when the charge cannot be taken', async () => {
    world.pauseCharge = true;
    await expect(run()).resolves.toMatchObject({ kind: HighlightUnitOutcomeKind.PAUSE });
    expect(ffmpeg.runs).toHaveLength(0);
  });

  it('gives up at once on times that cannot be cut', async () => {
    world.clips.rows[0]!['endMs'] = 900_000;
    await expect(run()).resolves.toEqual({
      kind: HighlightUnitOutcomeKind.FAIL,
      errorCode: HighlightErrorCode.HIGHLIGHT_RENDER_FAILED,
    });
    expect(world.renditions.rows[0]).toMatchObject({ status: 'FAILED' });
    expect(world.charges).toHaveLength(0);
  });

  it('refuses a unit input that is not its own', async () => {
    const unit = { ...world.unit(), input: { clipId: '../../etc', aspect: 'PORTRAIT' } };
    await expect(
      world.stage().runUnit(world.context(), unit, new AbortController().signal, noProgress),
    ).resolves.toMatchObject({ kind: HighlightUnitOutcomeKind.FAIL });
  });

  it('refuses to persist a result it did not write', async () => {
    await expect(
      persist({ kind: HighlightUnitOutcomeKind.DONE, result: { kind: 'RENDERED' } }),
    ).rejects.toThrow(TypeError);
  });
});
