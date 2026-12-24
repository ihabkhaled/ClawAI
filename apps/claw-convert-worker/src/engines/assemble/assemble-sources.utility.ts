import { FileErrorCode } from '@claw/shared-types';

import { DURATION_TOLERANCE_SEC, VIDEO_INPUTS } from '../video/constants/video.constants';
import type { VideoSource } from '../video/types/video.types';
import { inspectMedia, openVideo } from '../video/utilities/video-probe.utility';
import { failedCheck, overLimit, refuse } from '../video/utilities/video-refusal.utility';
import { MIN_CLIP_SECONDS, SOUND_INPUTS } from './assemble.constants';
import type {
  AssemblePlan,
  AssembleSettingValues,
  JobClock,
  PlannedClip,
  ReadSpec,
  SoundSource,
  SpecAsset,
} from './assemble.types';
import { frameOf } from './assemble-plan.utility';

function assetOf(read: ReadSpec, assetId: string): SpecAsset {
  return read.assets.get(assetId) ?? refuse(FileErrorCode.SOURCE_MISSING);
}

async function openSound(timed: JobClock, read: ReadSpec, assetId: string): Promise<SoundSource> {
  const { input, index } = assetOf(read, assetId);
  if (!SOUND_INPUTS.has(input.format)) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const facts = await inspectMedia(timed(), input, index);
  if (facts === null || facts.durationSec <= 0) {
    refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  if (facts.audioCodec === null) {
    refuse(FileErrorCode.NO_AUDIO_TRACK);
  }
  return { assetId, path: input.path, durationSec: facts.durationSec };
}

/**
 * Opens every asset once and decides each clip's real length, before anything is encoded: a clip
 * never runs past its file, a request over the limits is refused with the number.
 */
export async function planAssembly(
  timed: JobClock,
  read: ReadSpec,
  settings: AssembleSettingValues,
): Promise<AssemblePlan> {
  const { spec } = read;
  const notes = new Set<string>();
  const opened = new Map<string, VideoSource>();
  const clips: PlannedClip[] = [];
  for (const clip of spec.clips) {
    const { input, index } = assetOf(read, clip.assetId);
    if (!VIDEO_INPUTS.has(input.format)) {
      refuse(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    const source = opened.get(clip.assetId) ?? (await openVideo(timed(), input, index, notes));
    opened.set(clip.assetId, source);
    const startSec = (clip.trimStartMs ?? 0) / 1000;
    const available = source.durationSec - startSec;
    const seconds = Math.min(clip.seconds ?? available, available);
    if (seconds < MIN_CLIP_SECONDS) {
      failedCheck('clipLength');
    }
    clips.push({ assetId: clip.assetId, source, startSec, seconds, keepSound: clip.keepSound });
  }
  const totalSec = clips.reduce((sum, clip) => sum + clip.seconds, 0);
  const longest = Math.min(settings.maxOutputSeconds, timed().limits.maxDurationSec);
  if (totalSec > longest) {
    overLimit('durationSec', totalSec, longest);
  }
  const voice =
    spec.voiceAssetId === undefined ? null : await openSound(timed, read, spec.voiceAssetId);
  // Speech is never cut short in silence: a voice longer than the picture is refused.
  if (voice !== null && voice.durationSec > totalSec + DURATION_TOLERANCE_SEC) {
    failedCheck('voiceLength');
  }
  const music =
    spec.musicAssetId === undefined ? null : await openSound(timed, read, spec.musicAssetId);
  return {
    spec,
    frame: frameOf(spec.shape, spec.height),
    clips,
    voice,
    music,
    totalSec,
    notes,
  };
}
