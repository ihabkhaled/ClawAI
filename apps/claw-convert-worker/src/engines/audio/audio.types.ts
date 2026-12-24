import type { convertAudioSettings, SettingValuesOf } from '@claw/shared-convert';
import type {
  FileFormat,
  FileJobOutput,
  FileJobResult,
  FileOp,
  FileQuality,
} from '@claw/shared-types';

export type AudioSettingValues = SettingValuesOf<typeof convertAudioSettings>;

export type AudioFailure = Extract<FileJobResult, { ok: false }>;

/** Either the value, or the honest reason there is none. Expected failures are never thrown. */
export type Outcome<T> = { ok: true; value: T } | AudioFailure;

export type AudioOutputSpec = {
  /** ffmpeg encoder and muxer names. */
  encoder: string;
  muxer: string;
  /** What ffprobe must report when the output is reopened. */
  probeCodec: string;
  probeFormat: string;
  /** Takes a `-b:a` bitrate, so it can be made smaller. */
  hasBitrate: boolean;
  /** Bits per sample it can hold; a source with more loses some. */
  maxBits: number;
};

export type AudioProbe = {
  formatName: string;
  codec: string | null;
  codecTag: string;
  sampleRate: number;
  channels: number;
  /** Bits per sample; 0 for a lossy codec. */
  bits: number;
  declaredSec: number | null;
  hasTags: boolean;
};

export type AudioSource = {
  path: string;
  probe: AudioProbe;
  /** Measured by decoding, never taken from the header. */
  durationSec: number;
  /** `FileJobInfo.notes` codes: tracks of the file that were left out. */
  notes: readonly string[];
};

export type AudioCompress = { targetBytes?: number; quality?: FileQuality };

export type AudioPlan = {
  /** 0-based input positions to join, or null to convert each input on its own. */
  merge: readonly number[] | null;
  trim: { startSec?: number; endSec?: number } | null;
  gainDb: number;
  speed: number;
  compress: AudioCompress | null;
  keepMetadata: boolean;
};

/** Everything one ffmpeg encode needs: numbers, and paths the worker made. */
export type AudioRender = {
  sources: readonly AudioSource[];
  trim: { startSec: number; endSec: number } | null;
  gainDb: number;
  speed: number;
  keepMetadata: boolean;
  sampleRate: number;
  channels: number;
  bitrateKbps: number | null;
  /** The output must not be larger; lower bitrates are tried until it fits. */
  targetBytes: number | null;
  /** The lowest bitrate those tries may reach. */
  minBitrateKbps: number;
  /** The output holds less than its source did: rate, channels, bits, or a lossy codec. */
  isReduced: boolean;
  expectedSec: number;
};

export type AudioEncoded = {
  output: FileJobOutput;
  hadTags: boolean;
  isReduced: boolean;
  notes: readonly string[];
};

export type AudioRequest = {
  inputs: readonly FileFormat[];
  output: FileFormat;
  ops: readonly FileOp[];
};

export type SubtitleCue = {
  startSec: number;
  endSec: number;
  text: string;
  /** Colours, places or speaker marks the other subtitle format does not take. */
  isReduced?: boolean;
};

/** A cue whose end may not be known. */
export type TimedLine = Omit<SubtitleCue, 'endSec'> & { endSec: number | null };
