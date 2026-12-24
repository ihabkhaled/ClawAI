import { FileEngineId, FileErrorCode, FileFormat } from '@claw/shared-types';
import { MotionShape } from '@claw/shared-convert';
import { afterEach, describe, expect, it } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { VideoRefusal } from '../../video/utilities/video-refusal.utility';
import { checkLimits, frameSize, sceneFrames, withinDeadline } from '../motion-limits.utility';
import type { MotionSettingValues } from '../motion.types';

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

const disposals: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposals.splice(0).map((dispose) => dispose()));
});

async function job() {
  const made = await testJob({
    engine: FileEngineId.MOTION,
    inputs: [{ format: FileFormat.JSON, content: '{}' }],
    outputFormat: FileFormat.MP4,
  });
  disposals.push(made.dispose);
  return made.job;
}

function spec(scenes: number, seconds = 5, extra: Record<string, unknown> = {}) {
  return {
    version: 1,
    shape: '16:9',
    height: 720,
    fps: 30,
    style: 'clean',
    language: 'en',
    captions: false,
    scenes: Array.from({ length: scenes }, (_, index) => ({
      id: `s${String(index)}`,
      seconds,
      kind: 'title',
      move: 'fade',
      heading: 'Hello',
    })),
    ...extra,
  } as never;
}

function refusal(run: () => unknown): VideoRefusal {
  try {
    run();
  } catch (error: unknown) {
    if (error instanceof VideoRefusal) {
      return error;
    }
  }
  throw new Error('expected a refusal');
}

describe('frameSize', () => {
  it('takes the height as the short side', () => {
    expect(frameSize(MotionShape.Wide, 720)).toEqual({ width: 1280, height: 720 });
    expect(frameSize(MotionShape.Tall, 720)).toEqual({ width: 720, height: 1280 });
    expect(frameSize(MotionShape.Square, 480)).toEqual({ width: 480, height: 480 });
    expect(frameSize(MotionShape.Wide, 480)).toEqual({ width: 854, height: 480 });
  });
});

describe('sceneFrames', () => {
  it('rounds to whole frames and never below one', () => {
    expect(sceneFrames(2.5, 30)).toBe(75);
    expect(sceneFrames(0.001, 24)).toBe(1);
  });
});

describe('checkLimits', () => {
  it('accepts a spec inside every limit', async () => {
    expect(checkLimits(await job(), spec(3), SETTINGS)).toEqual({
      size: { width: 1280, height: 720 },
      fps: 30,
      totalFrames: 450,
    });
  });

  it('uses the admin frame rate when it is lower', async () => {
    expect(checkLimits(await job(), spec(1), { ...SETTINGS, maxFps: 24 }).fps).toBe(24);
  });

  it.each([
    ['scenes', spec(21), 'scenes'],
    ['total length', spec(4, 20), 'durationSec'],
    ['scene length', spec(1, 25), 'sceneSeconds'],
    [
      'text',
      spec(1, 5, {
        scenes: [{ id: 'a', seconds: 5, kind: 'text', move: 'none', body: 'x'.repeat(281) }],
      }),
      'sceneText',
    ],
  ])('refuses too many %s with the number', async (_, given, limit) => {
    const made = await job();
    const refused = refusal(() => checkLimits(made, given, SETTINGS));
    expect(refused.errorCode).toBe(FileErrorCode.LIMIT_EXCEEDED);
    expect(refused.errorParams?.limit).toBe(limit);
  });
});

describe('withinDeadline', () => {
  it('refuses when the time is used up', async () => {
    const made = await job();
    const refused = refusal(() => withinDeadline(made, Date.now() - 1));
    expect(refused.errorCode).toBe(FileErrorCode.TIMEOUT);
  });

  it('refuses a stopped job', async () => {
    const stopped = new AbortController();
    stopped.abort();
    const given = { ...(await job()), signal: stopped.signal };
    expect(refusal(() => withinDeadline(given, Date.now() + 1000)).errorParams?.check).toBe(
      'stopped',
    );
  });

  it('gives each program only the time that is left', async () => {
    const given = await job();
    expect(withinDeadline(given, Date.now() + 5000).limits.timeoutMs).toBeLessThanOrEqual(5000);
  });
});
