import { FileFormat, FileOpType } from '@claw/shared-types';

import type { AudioOutputSpec } from './audio.types';

function spec(
  encoder: string,
  muxer: string,
  probeCodec: string,
  probeFormat: string,
  hasBitrate: boolean,
  maxBits = Number.POSITIVE_INFINITY,
): AudioOutputSpec {
  return { encoder, muxer, probeCodec, probeFormat, hasBitrate, maxBits };
}

export const AUDIO_OUTPUTS: ReadonlyMap<FileFormat, AudioOutputSpec> = new Map([
  [FileFormat.MP3, spec('libmp3lame', 'mp3', 'mp3', 'mp3', true)],
  [FileFormat.WAV, spec('pcm_s16le', 'wav', 'pcm_s16le', 'wav', false, 16)],
  [FileFormat.M4A, spec('aac', 'ipod', 'aac', 'm4a', true)],
  [FileFormat.OGG, spec('libvorbis', 'ogg', 'vorbis', 'ogg', true)],
  [FileFormat.OPUS, spec('libopus', 'opus', 'opus', 'ogg', true)],
  [FileFormat.FLAC, spec('flac', 'flac', 'flac', 'flac', false, 24)],
]);

// Raw AAC (ADTS) is read only: nothing here writes it.
export const AUDIO_INPUTS: ReadonlySet<FileFormat> = new Set([
  ...AUDIO_OUTPUTS.keys(),
  FileFormat.AAC,
]);

export const VIDEO_INPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP4,
  FileFormat.MOV,
  FileFormat.WEBM,
  FileFormat.MKV,
  FileFormat.AVI,
  FileFormat.MPG,
  FileFormat.OGV,
]);

export const AUDIO_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.TRIM,
  FileOpType.MERGE,
  FileOpType.VOLUME,
  FileOpType.SPEED,
  FileOpType.COMPRESS,
  FileOpType.METADATA,
]);

/** Transcripts with timing, and subtitles, turned into subtitles or plain text. */
export const SUBTITLE_INPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.TXT,
  FileFormat.JSON,
  FileFormat.SRT,
  FileFormat.VTT,
]);
export const SUBTITLE_OUTPUTS: ReadonlySet<FileFormat> = new Set([
  FileFormat.SRT,
  FileFormat.VTT,
  FileFormat.TXT,
]);

/** Sample rates every encoder here accepts; another source rate is resampled. */
export const SAMPLE_RATES: ReadonlySet<number> = new Set([
  8000, 11_025, 12_000, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000,
]);
// invariant(wire): Opus is always coded at 48 kHz
export const OPUS_SAMPLE_RATE = 48_000;
// invariant(wire): libvorbis refuses common bitrates at low sample rates
export const VORBIS_SAMPLE_RATE = 44_100;
/** The bitrates MP3 defines; a computed one is rounded down to these. Highest first. */
export const BITRATE_STEPS: readonly number[] = [
  320, 256, 224, 192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32, 24, 16, 8,
];
// invariant(wire): libvorbis refuses less than this at every rate used here
export const VORBIS_MIN_KBPS = 32;
// invariant(wire): below this libvorbis refuses stereo at 44.1 kHz and up
export const VORBIS_FULL_RATE_KBPS = 48;
// invariant(wire): the rate at which libvorbis takes stereo down to its minimum
export const VORBIS_LOW_SAMPLE_RATE = 24_000;
/** The most one channel may get from encoders that refuse, not round, a higher bitrate. */
export const MONO_MAX_KBPS: ReadonlyMap<FileFormat, number> = new Map([
  [FileFormat.OGG, 224],
  [FileFormat.OPUS, 256],
]);
/** What a lossless source is called; written to a lossy format it loses quality. */
export const LOSSLESS_CODEC = /^(?:pcm_|flac$|alac$)/u;
/** Sample entry names of DRM protected audio. */
export const PROTECTED_CODEC_TAGS: ReadonlySet<string> = new Set(['drms', 'aavd', 'enca']);
/** Container tags whose removal the user is told about. */
export const PERSONAL_TAGS: ReadonlySet<string> = new Set([
  'title',
  'artist',
  'album',
  'comment',
  'location',
]);
// invariant(math): encoder padding and container rounding when two durations are compared
export const DURATION_TOLERANCE_SEC = 0.5;
// invariant(math): relative part of the same comparison, for long outputs
export const DURATION_TOLERANCE_RATIO = 0.02;
// invariant(math): share of a target size left for audio after container overhead
export const TARGET_SIZE_MARGIN = 0.95;
// invariant(math): peak ceiling of the limiter that stops a volume boost from clipping
export const LIMITER_CEILING = 0.97;
// invariant(math): ffmpeg's atempo keeps quality between these factors, so larger ones are chained
export const ATEMPO_MIN = 0.5;
// invariant(math): upper end of the same atempo range
export const ATEMPO_MAX = 2;
// invariant(math): size of one 16-bit PCM sample
export const PCM_BYTES_PER_SAMPLE = 2;
// invariant(wire): a subtitle timestamp has at most two hour digits
export const MAX_CUE_SEC = 359_999;
// invariant(math): decimals kept in a filter argument
export const FILTER_DIGITS = 4;
// invariant(unit): bits in one byte
export const BITS_PER_BYTE = 8;
// invariant(unit): bits per second in one kbit per second
export const UNITS_PER_KILO = 1000;
// invariant(math): speed factors are compared with settings written in percent
export const PERCENT = 100;
// invariant(unit): microseconds in one second, as ffmpeg's progress counts
export const MICROSECONDS = 1_000_000;
// invariant(wire): the progress line that carries the decoded position
export const PROGRESS_KEY = 'out_time_us=';
// invariant(unit): subtitle time units
export const MS_PER_SECOND = 1000;
// invariant(unit): subtitle time units
export const MS_PER_MINUTE = 60_000;
// invariant(unit): subtitle time units
export const MS_PER_HOUR = 3_600_000;
// invariant(unit): subtitle time units
export const SECONDS_PER_MINUTE = 60;
// invariant(unit): subtitle time units
export const SECONDS_PER_HOUR = 3600;
// invariant(wire): a timestamp carries milliseconds at most
export const MS_DIGITS = 3;
// invariant(security): the longest `[start - end]` stamp; a longer bracket is just text
export const MAX_STAMP_LENGTH = 32;
