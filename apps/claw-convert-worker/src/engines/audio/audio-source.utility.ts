/* oxlint-disable security/detect-non-literal-fs-filename -- the worker names every input path */
import { readFile } from 'node:fs/promises';

import { FileErrorCode, type FileJob, type FileJobInput } from '@claw/shared-types';

import { ToolStatus } from '../../core/enums/tool-status.enum';
import { ffmpegInput, runFfmpeg } from '../../core/media/ffmpeg.utility';
import { readableCopy } from '../../core/media/readable-copy.utility';
import {
  DURATION_TOLERANCE_RATIO,
  DURATION_TOLERANCE_SEC,
  PROTECTED_CODEC_TAGS,
  VIDEO_INPUTS,
} from './audio.constants';
import type { AudioFailure, AudioProbe, AudioSource, Outcome } from './audio.types';
import { done, fail, overLimit } from './audio-outcome.utility';
import { decodedSeconds, probeAudio, toolFailure } from './audio-probe.utility';
import {
  ID3_HEADER_BYTES,
  MP3_FRAME_MAX_BYTES,
  RIFF_CHUNK_BYTES,
  RIFF_HEADER_BYTES,
  RIFF_UNKNOWN_SIZE,
} from './audio-source.constants';

/** An MP3 states its length only in a Xing, Info or VBRI header; without one ffprobe guesses it. */
async function hasMp3Length(filePath: string): Promise<boolean> {
  const bytes = await readFile(filePath);
  const tagged = bytes.length > ID3_HEADER_BYTES && bytes.toString('latin1', 0, 3) === 'ID3';
  const size = tagged ? [...bytes.subarray(6, 10)].reduce((sum, byte) => sum * 128 + byte, 0) : 0;
  const start = tagged ? ID3_HEADER_BYTES + size : 0;
  const head = bytes.toString('latin1', start, start + MP3_FRAME_MAX_BYTES);
  return ['Xing', 'Info', 'VBRI'].some((mark) => head.includes(mark));
}

/** ffprobe reckons a WAV's length from the bytes that are there; its header says how many there were. */
async function wavSeconds(filePath: string, seconds: number): Promise<number | null> {
  const bytes = await readFile(filePath);
  let at = RIFF_HEADER_BYTES;
  while (at + RIFF_CHUNK_BYTES <= bytes.length) {
    const size = bytes.readUInt32LE(at + 4);
    const start = at + RIFF_CHUNK_BYTES;
    if (bytes.toString('latin1', at, at + 4) === 'data') {
      const there = bytes.length - start;
      return size >= RIFF_UNKNOWN_SIZE || there <= 0 ? null : (seconds * size) / there;
    }
    // A chunk of an odd size is followed by one empty byte.
    at = start + size + (size % 2);
  }
  return null;
}

/** The length the file states for its sound, or null when it is a guess or belongs to a picture. */
async function statedSeconds(
  input: FileJobInput,
  probe: AudioProbe,
  seconds: number,
): Promise<number | null> {
  if (probe.formatName === 'wav') {
    return wavSeconds(input.path, seconds);
  }
  if (VIDEO_INPUTS.has(input.format) || probe.formatName === 'aac') {
    return null;
  }
  const isKnown = probe.formatName !== 'mp3' || (await hasMp3Length(input.path));
  return isKnown ? probe.declaredSec : null;
}

/**
 * ffmpeg decodes what is left of a cut-off file and calls it a success. The MP4 family and Matroska
 * tell when their packets are walked to the end; a length far below the stated one tells for others.
 */
async function assertComplete(
  job: FileJob,
  input: FileJobInput,
  probe: AudioProbe,
  seconds: number,
): Promise<Outcome<null>> {
  const stated = await statedSeconds(input, probe, seconds);
  const missing = (stated ?? 0) - seconds;
  if (missing > Math.max(DURATION_TOLERANCE_SEC, seconds * DURATION_TOLERANCE_RATIO)) {
    return fail(FileErrorCode.SOURCE_CORRUPT, {
      check: 'duration',
      max: Math.round(stated ?? 0),
      got: Math.round(seconds),
    });
  }
  if (!/mov|matroska/.test(probe.formatName)) {
    return done(null);
  }
  const walked = await runFfmpeg(job, [
    '-xerror',
    ...ffmpegInput(input.path),
    '-map',
    '0:a:0',
    '-c',
    'copy',
    '-f',
    'null',
    '-',
  ]);
  if (walked.status !== ToolStatus.OK) {
    return toolFailure(walked, FileErrorCode.SOURCE_CORRUPT);
  }
  return walked.stderr.includes('File ended prematurely')
    ? fail(FileErrorCode.SOURCE_CORRUPT, { check: 'duration' })
    : done(null);
}

/** One input, probed and measured. Too long is refused with the number before anything is encoded. */
async function openAsIs(job: FileJob, input: FileJobInput): Promise<Outcome<AudioSource>> {
  const probe = await probeAudio(job, input.path);
  if (!probe.ok) {
    return probe;
  }
  const { codec, codecTag, declaredSec } = probe.value;
  if (PROTECTED_CODEC_TAGS.has(codecTag)) {
    return fail(FileErrorCode.PROTECTED_CONTENT);
  }
  if (codec === null) {
    return fail(FileErrorCode.NO_AUDIO_TRACK);
  }
  const max = job.limits.maxDurationSec;
  if (declaredSec !== null && declaredSec > max + DURATION_TOLERANCE_SEC) {
    return overLimit('durationSec', max, declaredSec);
  }
  const seconds = await decodedSeconds(job, input.path, max + 1);
  if (!seconds.ok) {
    return seconds;
  }
  if (seconds.value > max + DURATION_TOLERANCE_SEC) {
    return overLimit('durationSec', max, seconds.value);
  }
  const complete = await assertComplete(job, input, probe.value, seconds.value);
  return complete.ok
    ? done({ path: input.path, probe: probe.value, durationSec: seconds.value, notes: [] })
    : complete;
}

function isUnlistedCodec(failure: AudioFailure): boolean {
  return (
    failure.errorCode === FileErrorCode.UNSUPPORTED_SOURCE &&
    failure.errorParams?.['check'] === 'codec'
  );
}

/**
 * A sound track whose decoder is not on the allow-list (DTS, TrueHD) is skipped when another one can be
 * read: the readable tracks are copied, and the notes say what was left out. With no readable sound
 * nothing asked for can be made, and the refusal stays.
 */
async function openSource(job: FileJob, input: FileJobInput): Promise<Outcome<AudioSource>> {
  const opened = await openAsIs(job, input);
  if (opened.ok || !isUnlistedCodec(opened)) {
    return opened;
  }
  const copy = await readableCopy(job, input.path, job.inputs.indexOf(input), 'audio');
  if (!copy.ok) {
    return copy.reason === 'nothing'
      ? opened
      : toolFailure(copy.result, FileErrorCode.SOURCE_CORRUPT);
  }
  const again = await openAsIs(job, { ...input, path: copy.path });
  return again.ok ? done({ ...again.value, notes: copy.notes }) : again;
}

/** The inputs of one output; together they must still be short. */
export async function openSources(
  job: FileJob,
  inputs: readonly FileJobInput[],
): Promise<Outcome<AudioSource[]>> {
  const sources: AudioSource[] = [];
  for (const input of inputs) {
    const source = await openSource(job, input);
    if (!source.ok) {
      return source;
    }
    sources.push(source.value);
  }
  const totalSec = sources.reduce((sum, source) => sum + source.durationSec, 0);
  const max = job.limits.maxDurationSec;
  return totalSec > max + DURATION_TOLERANCE_SEC
    ? overLimit('durationSec', max, totalSec)
    : done(sources);
}
