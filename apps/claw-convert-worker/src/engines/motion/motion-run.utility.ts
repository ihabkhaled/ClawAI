import { type MotionSpec, motionSpecSchema } from '@claw/shared-convert';
import { FileErrorCode, FileFormat, type FileJob, type FileJobResult } from '@claw/shared-types';

import { readUtf8, removeStem } from '../video/utilities/video-files.utility';
import { refuse } from '../video/utilities/video-refusal.utility';
import { checkAssets, indexAssets, openSound } from './motion-assets.utility';
import { joinScenes } from './motion-join.utility';
import { checkLimits } from './motion-limits.utility';
import { renderSceneClip } from './motion-scene.utility';
import { MS_PER_SECOND, PART_STEM, SCENE_STEM, SPEC_MAX_BYTES } from './motion.constants';
import type { MotionContext, MotionDeps, MotionSettingValues, SceneClip } from './motion.types';

/** The first input is the storyboard (JSON); it is checked by the shared schema before anything else happens. */
async function readSpec(job: FileJob): Promise<MotionSpec> {
  const [first] = job.inputs;
  if (first?.format !== FileFormat.JSON) {
    return refuse(FileErrorCode.SOURCE_MISSING, { check: 'spec' });
  }
  if (first.bytes > SPEC_MAX_BYTES) {
    return refuse(FileErrorCode.LIMIT_EXCEEDED, {
      limit: 'specBytes',
      got: first.bytes,
      max: SPEC_MAX_BYTES,
    });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readUtf8(first.path));
  } catch {
    return refuse(FileErrorCode.SOURCE_CORRUPT, { check: 'spec' });
  }
  const checked = motionSpecSchema.safeParse(parsed);
  return checked.success ? checked.data : refuse(FileErrorCode.SOURCE_CORRUPT, { check: 'spec' });
}

export async function runMotionJob(
  job: FileJob,
  settings: MotionSettingValues,
  deps: MotionDeps,
): Promise<FileJobResult> {
  if (!settings.enabled || job.outputFormat !== FileFormat.MP4) {
    return refuse(FileErrorCode.ENGINE_UNAVAILABLE, { check: 'switchedOff' });
  }
  const startedAt = Date.now();
  const spec = await readSpec(job);
  const { size, fps } = checkLimits(job, spec, settings);
  const assets = indexAssets(job);
  checkAssets(spec, assets, settings);
  const context: MotionContext = {
    job,
    spec,
    settings,
    deps,
    assets,
    size,
    fps,
    digits: deps.digitsOf(spec.scenes, spec.language),
    pictures: deps.picturesOf(spec.scenes),
    deadline:
      startedAt + Math.min(settings.renderTimeoutSeconds * MS_PER_SECOND, job.limits.timeoutMs),
  };
  const voice = await openSound(job, assets, spec.voiceAssetId);
  const music = await openSound(job, assets, spec.musicAssetId);
  const clips: SceneClip[] = [];
  for (const [index, scene] of spec.scenes.entries()) {
    clips.push(await renderSceneClip(context, scene, index));
  }
  const output = await joinScenes(context, clips, voice, music);
  await removeStem(job.scratchDir, SCENE_STEM);
  await removeStem(job.scratchDir, PART_STEM);
  return { ok: true, outputs: [output] };
}
