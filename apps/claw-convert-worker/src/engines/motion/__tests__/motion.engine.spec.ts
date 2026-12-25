import { FileEngineId, FileErrorCode, FileFormat } from '@claw/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { createMotionEngine } from '../motion.engine';
import type { MotionDeps, MotionSettingValues } from '../motion.types';

const SETTINGS: MotionSettingValues = {
  enabled: true,
  maxScenes: 20,
  maxSeconds: 60,
  maxSceneSeconds: 20,
  maxPictures: 12,
  maxLayersPerScene: 24,
  maxTextPerScene: 280,
  maxFps: 30,
  maxAnimatedSeconds: 3,
  maxPipeBytes: 24_000_000,
  renderTimeoutSeconds: 300,
  musicPercent: 18,
};

const DEPS: MotionDeps = {
  drawScene: () => ({
    background: { svg: '', box: { x: 0, y: 0, width: 1, height: 1 } },
    ambient: null,
    pictures: [],
    layers: [],
    art: [],
  }),
  captionLook: () => ({ background: '#000', text: '#fff', opacity: 1, bottom: 0.08, radius: 0 }),
  introColour: () => '#101820',
  entranceLook: () => ({ enterSec: 0.4, staggerSec: 0.1, slide: 0.04 }),
  digitsOf: () => 'latn',
  picturesOf: () => new Map<string, string>(),
  localise: (text) => text,
};

const disposals: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposals.splice(0).map((dispose) => dispose()));
});

async function job(content: string, outputFormat = FileFormat.MP4) {
  const made = await testJob({
    engine: FileEngineId.MOTION,
    inputs: [{ format: FileFormat.JSON, content }],
    outputFormat,
  });
  disposals.push(made.dispose);
  return made.job;
}

describe('createMotionEngine', () => {
  it('takes a storyboard, its pictures, clips and sound to an MP4 and nothing else', () => {
    const engine = createMotionEngine(SETTINGS, DEPS);
    expect(engine.supports(FileFormat.JSON, null, FileFormat.MP4)).toBe(true);
    expect(engine.supports(FileFormat.JSON, null, FileFormat.PDF)).toBe(false);
    expect(engine.supports(FileFormat.PNG, null, FileFormat.MP4)).toBe(true);
    expect(engine.supports(FileFormat.MP3, null, FileFormat.MP4)).toBe(true);
    expect(engine.supports(FileFormat.PDF, null, FileFormat.MP4)).toBe(false);
    expect(engine.supports(FileFormat.JSON, null, FileFormat.WEBM)).toBe(false);
  });

  it('answers unavailable when an admin switched it off', async () => {
    const engine = createMotionEngine({ ...SETTINGS, enabled: false }, DEPS);
    expect(await engine.run(await job('{}'))).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
  });

  it('refuses text that is not a storyboard', async () => {
    const engine = createMotionEngine(SETTINGS, DEPS);
    expect(await engine.run(await job('not json'))).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it('refuses a storyboard with a hostile field', async () => {
    const engine = createMotionEngine(SETTINGS, DEPS);
    const hostile = JSON.stringify({
      version: 1,
      scenes: [{ kind: 'title', ffmpeg: '-i /etc/passwd' }],
    });
    expect(await engine.run(await job(hostile))).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });

  it('refuses a storyboard larger than the fixed size', async () => {
    const engine = createMotionEngine(SETTINGS, DEPS);
    const result = await engine.run(await job(`{"x":"${'a'.repeat(300_000)}"}`));
    expect(result).toMatchObject({ ok: false, errorCode: FileErrorCode.LIMIT_EXCEEDED });
  });
});

describe('engine id', () => {
  it('is its own engine, apart from the short video line', () => {
    expect(createMotionEngine(SETTINGS, DEPS).id).toBe(FileEngineId.MOTION);
  });
});
