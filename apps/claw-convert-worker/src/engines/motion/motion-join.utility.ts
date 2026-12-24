import { rm } from 'node:fs/promises';

import { FileErrorCode, FileFormat, type FileJob, type FileJobOutput } from '@claw/shared-types';

import { scratchPath } from '../video/utilities/video-files.utility';
import { inspectMedia } from '../video/utilities/video-probe.utility';
import { ffmpegOrRefuse, overLimit, refuse } from '../video/utilities/video-refusal.utility';
import { verifiedOutput } from '../video/utilities/video-verify.utility';
import { joinArgs } from './motion-graph.utility';
import { withinDeadline } from './motion-limits.utility';
import {
  AUDIO_KBPS,
  BITS_PER_BYTE,
  BITS_PER_KILOBIT,
  FINAL_STEM,
  MIN_VIDEO_KBPS,
  OUTPUT_SHARE,
  VOICE_TOLERANCE_SEC,
} from './motion.constants';
import type { MotionContext, SceneClip, SoundTrack } from './motion.types';

/** The most video bitrate that keeps the file under the output limit; below the floor the video is refused. */
export function videoKbps(job: FileJob, lengthSec: number, hasSound: boolean): number {
  const total =
    (job.limits.maxOutputBytes * BITS_PER_BYTE * OUTPUT_SHARE) / lengthSec / BITS_PER_KILOBIT;
  const kbps = Math.floor(total - (hasSound ? AUDIO_KBPS : 0));
  if (kbps < MIN_VIDEO_KBPS) {
    overLimit('outputBytes', lengthSec, job.limits.maxOutputBytes);
  }
  return kbps;
}

/** Joins the scene clips with the sound and writes the one video, then reopens it. */
export async function joinScenes(
  context: MotionContext,
  clips: readonly SceneClip[],
  voice: SoundTrack | null,
  music: SoundTrack | null,
): Promise<FileJobOutput> {
  const { job, fps } = context;
  const lengthSec = clips.reduce((sum, clip) => sum + clip.frames, 0) / fps;
  if (voice !== null && voice.durationSec > lengthSec + VOICE_TOLERANCE_SEC) {
    refuse(FileErrorCode.CONVERSION_FAILED, { check: 'voiceLonger' });
  }
  const sounds = [voice, music].filter((sound): sound is SoundTrack => sound !== null);
  const target = scratchPath(job.scratchDir, FINAL_STEM, FileFormat.MP4);
  const request = {
    clips: clips.length,
    fps,
    lengthSec,
    voiceIndex: voice === null ? null : clips.length,
    musicIndex: music === null ? null : clips.length + (voice === null ? 0 : 1),
    musicPercent: context.settings.musicPercent,
  };
  const timed = withinDeadline(job, context.deadline);
  await ffmpegOrRefuse(
    timed,
    joinArgs(
      clips.map((clip) => clip.path),
      sounds.map((sound) => sound.asset.path),
      request,
      videoKbps(job, lengthSec, sounds.length > 0),
      target,
    ),
  );
  await Promise.all(clips.map((clip) => rm(clip.path, { force: true })));
  const output = await verifiedOutput(timed, target, {
    format: FileFormat.MP4,
    durationSec: lengthSec,
  });
  if (sounds.length > 0 && !(await inspectMedia(timed, output, 0))?.audioCodec) {
    refuse(FileErrorCode.VERIFY_FAILED, { check: 'sound' });
  }
  return output;
}
