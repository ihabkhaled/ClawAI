import { FileErrorCode, FileFormat, type FileJob } from '@claw/shared-types';

import { assertWhole, inspectMedia, readPackets } from '../video/utilities/video-probe.utility';
import { overLimit, refuse } from '../video/utilities/video-refusal.utility';
import { CLIP_FORMATS, PICTURE_FORMATS, SOUND_FORMATS } from './motion.constants';
import type { MotionAsset, MotionAssets, MotionSettingValues, SoundTrack } from './motion.types';
import type { MotionSpec } from '@claw/shared-convert';

/** Inputs after the spec, found by the name the host gave them (the asset id); a name twice is refused. */
export function indexAssets(job: FileJob): MotionAssets {
  const assets = new Map<string, MotionAsset>();
  for (const [index, input] of job.inputs.entries()) {
    if (index === 0) {
      continue;
    }
    const assetId = input.name ?? '';
    if (assetId === '' || assets.has(assetId)) {
      refuse(FileErrorCode.SOURCE_MISSING, { check: 'assetName' });
    }
    assets.set(assetId, { ...input, index, assetId });
  }
  return assets;
}

/** Every id the spec names is there with the kind of file its place needs; pictures are counted. */
export function checkAssets(
  spec: MotionSpec,
  assets: MotionAssets,
  settings: MotionSettingValues,
): void {
  const pictures = new Set<string>();
  for (const scene of spec.scenes) {
    if (scene.assetId === undefined) {
      continue;
    }
    const asset = assets.get(scene.assetId);
    const allowed = scene.kind === 'clip' ? CLIP_FORMATS : PICTURE_FORMATS;
    if (asset === undefined || !allowed.has(asset.format)) {
      refuse(FileErrorCode.SOURCE_MISSING, { check: 'asset' });
    }
    if (scene.kind !== 'clip') {
      pictures.add(scene.assetId);
    }
  }
  if (pictures.size > settings.maxPictures) {
    overLimit('pictures', pictures.size, settings.maxPictures);
  }
  for (const id of [spec.voiceAssetId, spec.musicAssetId]) {
    if (id !== undefined && !SOUND_FORMATS.has(assets.get(id)?.format ?? FileFormat.JSON)) {
      refuse(FileErrorCode.SOURCE_MISSING, { check: 'sound' });
    }
  }
}

/** The sound is opened, must have a sound track, and its real length (from the packets) is read. */
export async function openSound(
  job: FileJob,
  assets: MotionAssets,
  assetId: string | undefined,
): Promise<SoundTrack | null> {
  const asset = assetId === undefined ? undefined : assets.get(assetId);
  if (asset === undefined) {
    return null;
  }
  const media = await inspectMedia(job, asset, asset.index);
  if (media === null) {
    return refuse(FileErrorCode.SOURCE_CORRUPT, { check: 'sound' });
  }
  if (media.audioCodec === null) {
    return refuse(FileErrorCode.NO_AUDIO_TRACK);
  }
  const packets = await readPackets(job, asset, media);
  if (asset.format !== FileFormat.MP3) {
    assertWhole(media, packets);
  }
  return packets.endSec <= 0
    ? refuse(FileErrorCode.SOURCE_CORRUPT, { check: 'sound' })
    : { asset, durationSec: packets.endSec };
}
