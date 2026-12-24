import { rm } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode, FileFormat, type FileJobOutput } from '@claw/shared-types';

import { ffmpegInput } from '../../core/media/ffmpeg.utility';
import { FFMPEG_THREADS, MUXERS } from '../video/constants/video.constants';
import { removeStem, scratchPath, sizeOf, writeText } from '../video/utilities/video-files.utility';
import { indexArgs } from '../video/utilities/video-filter.utility';
import { inspectMedia } from '../video/utilities/video-probe.utility';
import {
  failedCheck,
  ffmpegOrRefuse,
  overLimit,
  refuse,
} from '../video/utilities/video-refusal.utility';
import { verifiedOutput } from '../video/utilities/video-verify.utility';
import {
  ASSEMBLE_OUTPUT,
  AUDIO_RATE,
  CAPTION_FILE,
  FINAL_AUDIO_KBPS,
  FINAL_STEM,
  MIN_PART_CRF,
  PART_AUDIO_KBPS,
  PART_CRF_LEAD,
  PART_STEM,
} from './assemble.constants';
import type {
  AssemblePlan,
  AssembleSettingValues,
  JobClock,
  PlannedClip,
  SpecAsset,
} from './assemble.types';
import { assDocument, captionCues } from './assemble-caption-ass.utility';
import { finalGraph, partGraph } from './assemble-graph.utility';
import { fadeOf, secondsArg } from './assemble-plan.utility';

/** Common end of every file written here: no metadata, no data or subtitle streams. */
function writeArgs(seconds: number, target: string): string[] {
  return [
    ...['-map_metadata', '-1', '-map_chapters', '-1', '-dn', '-sn'],
    ...['-threads', FFMPEG_THREADS, '-t', secondsArg(seconds)],
    ...['-f', MUXERS.get(FileFormat.MP4) ?? 'mp4', `file:${target}`],
  ];
}

function partArgs(plan: AssemblePlan, clip: PlannedClip, crf: number, target: string): string[] {
  const fadeSec = fadeOf(plan.spec.fadeMs, clip.seconds);
  const graph = partGraph({
    frame: plan.frame,
    fps: plan.spec.fps,
    seconds: clip.seconds,
    fadeSec,
    clip,
  });
  return [
    ...['-filter_complex_threads', '1'],
    ...['-threads', FFMPEG_THREADS, '-ss', secondsArg(clip.startSec)],
    ...['-t', secondsArg(clip.seconds), ...ffmpegInput(clip.source.path)],
    ...['-filter_complex', graph, '-map', '[v]', '-map', '[a]'],
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'],
    ...['-c:a', 'aac', '-b:a', `${String(PART_AUDIO_KBPS)}k`],
    ...['-ar', String(AUDIO_RATE), '-ac', '2'],
    ...writeArgs(clip.seconds, target),
  ];
}

/** Frees the shared disk of an asset once nothing needs it any more. */
async function release(clip: PlannedClip, asset: SpecAsset | undefined): Promise<void> {
  await rm(clip.source.path, { force: true });
  if (asset !== undefined) {
    await rm(asset.input.path, { force: true });
  }
}

/**
 * Each clip becomes one small file of the final size, one at a time, and its source is deleted as
 * soon as no later clip needs it: the 512 MB /tmp then never holds all the sources and all the
 * parts together.
 */
export async function renderParts(
  timed: JobClock,
  plan: AssemblePlan,
  settings: AssembleSettingValues,
  assets: ReadonlyMap<string, SpecAsset>,
): Promise<string[]> {
  const job = timed();
  const keep = new Set([plan.voice?.assetId, plan.music?.assetId]);
  const left = new Map<string, number>();
  for (const clip of plan.clips) {
    left.set(clip.assetId, (left.get(clip.assetId) ?? 0) + 1);
  }
  const crf = Math.max(MIN_PART_CRF, settings.videoCrf - PART_CRF_LEAD);
  const parts: string[] = [];
  let bytes = 0;
  for (const [index, clip] of plan.clips.entries()) {
    const target = scratchPath(job.scratchDir, `${PART_STEM}-${String(index)}`, ASSEMBLE_OUTPUT);
    await ffmpegOrRefuse(timed(), partArgs(plan, clip, crf, target));
    const size = await sizeOf(target);
    if (size === 0) {
      failedCheck('part');
    }
    bytes += size;
    if (bytes > job.limits.maxInputBytes) {
      overLimit('workBytes', bytes, job.limits.maxInputBytes);
    }
    parts.push(target);
    const remaining = (left.get(clip.assetId) ?? 1) - 1;
    left.set(clip.assetId, remaining);
    if (remaining === 0 && !keep.has(clip.assetId)) {
      await release(clip, assets.get(clip.assetId));
    }
  }
  return parts;
}

function assertCaptionTimes(plan: AssemblePlan): void {
  const totalMs = plan.totalSec * 1000;
  for (const caption of plan.spec.captions) {
    if (caption.endMs <= caption.startMs || caption.startMs >= totalMs) {
      failedCheck('captions');
    }
  }
}

function finalArgs(
  plan: AssemblePlan,
  settings: AssembleSettingValues,
  parts: readonly string[],
  hasCaptions: boolean,
  target: string,
): string[] {
  const { voice, music, spec } = plan;
  const voiceInput = voice === null ? null : parts.length;
  const musicInput = music === null ? null : parts.length + (voice === null ? 0 : 1);
  const graph = finalGraph({
    partCount: parts.length,
    hasCaptions,
    hasClipSound: plan.clips.some((clip) => clip.keepSound && clip.source.audioCodec !== null),
    voiceInput,
    musicInput,
    totalSec: plan.totalSec,
    fadeSec: fadeOf(spec.fadeMs, plan.totalSec),
    musicPercent: settings.musicPercent,
    duckRatio: settings.duckRatio,
    loudnessLufs: settings.loudnessTargetLufs,
  });
  return [
    ...['-filter_complex_threads', '1'],
    ...parts.flatMap((part) => ['-threads', FFMPEG_THREADS, ...ffmpegInput(part)]),
    ...(voice === null ? [] : ['-threads', FFMPEG_THREADS, ...ffmpegInput(voice.path)]),
    // A short piece of music plays again until the picture ends.
    ...(music === null
      ? []
      : ['-stream_loop', '-1', '-threads', FFMPEG_THREADS, ...ffmpegInput(music.path)]),
    ...['-filter_complex', graph, '-map', '[v]', '-map', '[a]'],
    ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(settings.videoCrf)],
    ...['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', `${String(FINAL_AUDIO_KBPS)}k`],
    ...['-ar', String(AUDIO_RATE), ...indexArgs(ASSEMBLE_OUTPUT, false)],
    ...writeArgs(plan.totalSec, target),
  ];
}

/** Joins the parts, mixes the sound, burns the captions, and reopens the result. */
export async function renderFinal(
  timed: JobClock,
  plan: AssemblePlan,
  settings: AssembleSettingValues,
  parts: readonly string[],
): Promise<FileJobOutput> {
  const job = timed();
  assertCaptionTimes(plan);
  const cues = captionCues(plan.spec.captions, plan.spec.shape, plan.totalSec * 1000);
  if (cues.length > 0) {
    await writeText(
      path.join(job.scratchDir, CAPTION_FILE),
      assDocument(cues, plan.spec.shape, plan.frame),
    );
  }
  const target = scratchPath(job.scratchDir, FINAL_STEM, ASSEMBLE_OUTPUT);
  await ffmpegOrRefuse(timed(), finalArgs(plan, settings, parts, cues.length > 0, target));
  await removeStem(job.scratchDir, PART_STEM);
  const output = await verifiedOutput(timed(), target, {
    format: ASSEMBLE_OUTPUT,
    durationSec: plan.totalSec,
  });
  const facts = await inspectMedia(timed(), output, 0);
  if (facts?.width !== plan.frame.width || facts.height !== plan.frame.height) {
    refuse(FileErrorCode.VERIFY_FAILED, { check: 'size' });
  }
  return output;
}
