/* oxlint-disable security/detect-object-injection -- the key is read from the spec by our own parser, never from a caller */
import {
  ASSEMBLE_SPEC_MAX_BYTES,
  type AssembleSpec,
  assembleSpecSchema,
  ASSET_ID_PATTERN,
} from '@claw/shared-convert';
import { FileErrorCode, FileFormat, type FileJob } from '@claw/shared-types';

import { readUtf8 } from '../video/utilities/video-files.utility';
import { failedCheck, overLimit, refuse } from '../video/utilities/video-refusal.utility';
import type { AssembleSettingValues, ReadSpec, SpecAsset } from './assemble.types';
import { frameOf } from './assemble-plan.utility';

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** What the spec asks for must fit what an admin set and what this job may do. */
export function assertWithinLimits(
  job: FileJob,
  spec: AssembleSpec,
  settings: AssembleSettingValues,
): void {
  if (spec.clips.length > settings.maxClips) {
    overLimit('clips', spec.clips.length, settings.maxClips);
  }
  if (spec.captions.length > settings.maxCaptions) {
    overLimit('captions', spec.captions.length, settings.maxCaptions);
  }
  const longest = Math.max(0, ...spec.captions.map((caption) => caption.text.length));
  if (longest > settings.maxCaptionChars) {
    overLimit('captionChars', longest, settings.maxCaptionChars);
  }
  if (spec.fadeMs > settings.maxFadeMs) {
    overLimit('fadeMs', spec.fadeMs, settings.maxFadeMs);
  }
  if (spec.height > job.limits.maxVideoHeight) {
    overLimit('videoHeight', spec.height, job.limits.maxVideoHeight);
  }
  const { width, height } = frameOf(spec.shape, spec.height);
  if (width * height > job.limits.maxPixels) {
    overLimit('pixels', width * height, job.limits.maxPixels);
  }
}

/** The assets by the name they were sent with; every one is used and every used one is there. */
function assetsOf(job: FileJob, spec: AssembleSpec, specIndex: number): Map<string, SpecAsset> {
  const assets = new Map<string, SpecAsset>();
  for (const [index, input] of job.inputs.entries()) {
    if (index === specIndex) {
      continue;
    }
    const name = input.name ?? '';
    if (!ASSET_ID_PATTERN.test(name) || assets.has(name)) {
      failedCheck('assetName');
    }
    assets.set(name, { input, index });
  }
  const used = new Set([
    ...spec.clips.map((clip) => clip.assetId),
    ...(spec.voiceAssetId === undefined ? [] : [spec.voiceAssetId]),
    ...(spec.musicAssetId === undefined ? [] : [spec.musicAssetId]),
  ]);
  if ([...used].some((id) => !assets.has(id))) {
    refuse(FileErrorCode.SOURCE_MISSING);
  }
  // A file nobody uses would only fill the shared 512 MB /tmp.
  if (assets.size !== used.size) {
    failedCheck('unusedInput');
  }
  return assets;
}

/** The spec is the one JSON input; it is read as UTF-8 and checked before any media is opened. */
export async function readAssembleSpec(
  job: FileJob,
  settings: AssembleSettingValues,
): Promise<ReadSpec> {
  const specIndexes = job.inputs.flatMap((input, index) =>
    input.format === FileFormat.JSON ? [index] : [],
  );
  const specIndex = specIndexes[0];
  const input = specIndex === undefined ? undefined : job.inputs[specIndex];
  if (specIndexes.length !== 1 || input === undefined || specIndex === undefined) {
    return failedCheck('spec');
  }
  if (input.bytes > ASSEMBLE_SPEC_MAX_BYTES) {
    overLimit('specBytes', input.bytes, ASSEMBLE_SPEC_MAX_BYTES);
  }
  const parsed = assembleSpecSchema.safeParse(parsedJson(await readUtf8(input.path)));
  if (!parsed.success) {
    return failedCheck('spec');
  }
  assertWithinLimits(job, parsed.data, settings);
  return { spec: parsed.data, assets: assetsOf(job, parsed.data, specIndex) };
}
