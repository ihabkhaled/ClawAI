import { FileErrorCode, type FileJob } from '@claw/shared-types';
import type { MotionSpec } from '@claw/shared-convert';

import { overLimit, refuse } from '../video/utilities/video-refusal.utility';
import { ANIMATED_KINDS, MIN_SCENE_SEC, SHAPE_RATIOS } from './motion.constants';
import type { MotionScene, MotionSettingValues, Size } from './motion.types';

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

/** The spec's height is the short side, as in "720p": a vertical 720 video is 720 by 1280. */
export function frameSize(shape: MotionSpec['shape'], height: number): Size {
  const [wide, high] = SHAPE_RATIOS.get(shape) ?? refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  return {
    width: even((height * wide) / Math.min(wide, high)),
    height: even((height * high) / Math.min(wide, high)),
  };
}

export function sceneFrames(seconds: number, fps: number): number {
  return Math.max(1, Math.round(seconds * fps));
}

export function textLength(scene: MotionScene): number {
  const items = scene.items ?? [];
  return (
    (scene.heading?.length ?? 0) +
    (scene.body?.length ?? 0) +
    items.reduce((sum: number, item: string) => sum + item.length, 0)
  );
}

export function isAnimated(scene: MotionScene): boolean {
  return ANIMATED_KINDS.has(scene.kind);
}

/** Refuses what a spec asks beyond the job's limits and the admin's numbers, before anything is drawn. */
export function checkLimits(
  job: FileJob,
  spec: MotionSpec,
  settings: MotionSettingValues,
): { size: Size; fps: number; totalFrames: number } {
  const fps = Math.min(spec.fps, settings.maxFps);
  const size = frameSize(spec.shape, spec.height);
  if (spec.height > job.limits.maxVideoHeight) {
    overLimit('height', spec.height, job.limits.maxVideoHeight);
  }
  if (size.width * size.height > job.limits.maxPixels) {
    overLimit('pixels', size.width * size.height, job.limits.maxPixels);
  }
  if (spec.scenes.length === 0) {
    refuse(FileErrorCode.SOURCE_MISSING, { check: 'scenes' });
  }
  if (spec.scenes.length > settings.maxScenes) {
    overLimit('scenes', spec.scenes.length, settings.maxScenes);
  }
  let totalFrames = 0;
  for (const scene of spec.scenes) {
    if (scene.seconds < MIN_SCENE_SEC) {
      refuse(FileErrorCode.LIMIT_EXCEEDED, {
        limit: 'sceneMinSeconds',
        got: scene.seconds,
        max: MIN_SCENE_SEC,
      });
    }
    if (scene.seconds > settings.maxSceneSeconds) {
      overLimit('sceneSeconds', scene.seconds, settings.maxSceneSeconds);
    }
    if (textLength(scene) > settings.maxTextPerScene) {
      overLimit('sceneText', textLength(scene), settings.maxTextPerScene);
    }
    totalFrames += sceneFrames(scene.seconds, fps);
  }
  const ceiling = Math.min(settings.maxSeconds, job.limits.maxDurationSec);
  if (totalFrames / fps > ceiling) {
    overLimit('durationSec', totalFrames / fps, ceiling);
  }
  return { size, fps, totalFrames };
}

/** The job with only the time that is left: every program started for it is stopped at the deadline. */
export function withinDeadline(job: FileJob, deadline: number): FileJob {
  if (job.signal.aborted) {
    refuse(FileErrorCode.CONVERSION_FAILED, { check: 'stopped' });
  }
  const left = deadline - Date.now();
  if (left <= 0) {
    refuse(FileErrorCode.TIMEOUT);
  }
  return { ...job, limits: { ...job.limits, timeoutMs: Math.min(left, job.limits.timeoutMs) } };
}
