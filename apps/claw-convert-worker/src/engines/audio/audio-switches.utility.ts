import { convertAudioSettings, settingValues } from '@claw/shared-convert';
import {
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';

import { PERCENT, SUBTITLE_INPUTS, VIDEO_INPUTS } from './audio.constants';
import { fail } from './audio-outcome.utility';
import type { AudioFailure, AudioRequest, AudioSettingValues } from './audio.types';

const OP_SWITCHES: ReadonlyMap<FileOpType, keyof AudioSettingValues> = new Map([
  [FileOpType.TRIM, 'trimEnabled'],
  [FileOpType.MERGE, 'mergeEnabled'],
  [FileOpType.VOLUME, 'volumeEnabled'],
  [FileOpType.SPEED, 'speedEnabled'],
  [FileOpType.COMPRESS, 'compressEnabled'],
]);

const FORMAT_SWITCHES: ReadonlyMap<FileFormat, keyof AudioSettingValues> = new Map([
  [FileFormat.MP3, 'mp3Enabled'],
  [FileFormat.WAV, 'wavEnabled'],
  [FileFormat.M4A, 'm4aEnabled'],
  [FileFormat.OGG, 'oggEnabled'],
  [FileFormat.OPUS, 'opusEnabled'],
  [FileFormat.FLAC, 'flacEnabled'],
  [FileFormat.SRT, 'subtitlesEnabled'],
  [FileFormat.VTT, 'subtitlesEnabled'],
]);

export function defaultAudioSettings(): AudioSettingValues {
  return settingValues(convertAudioSettings);
}

function switchesOf(request: AudioRequest): (keyof AudioSettingValues)[] {
  const names = request.ops.map((op) => OP_SWITCHES.get(op.type));
  names.push(FORMAT_SWITCHES.get(request.output));
  if (request.inputs.some((input) => VIDEO_INPUTS.has(input))) {
    names.push('extractEnabled');
  }
  if (request.inputs.every((input) => SUBTITLE_INPUTS.has(input))) {
    names.push('subtitlesEnabled');
  }
  return names.filter((name) => name !== undefined);
}

function outOfRange(op: FileOp, values: AudioSettingValues): keyof AudioSettingValues | null {
  if (op.type === FileOpType.VOLUME) {
    return Math.abs(op.gainDb) > values.maxGainDb ? 'maxGainDb' : null;
  }
  if (op.type !== FileOpType.SPEED) {
    return null;
  }
  if (op.factor * PERCENT < values.minSpeedPercent) {
    return 'minSpeedPercent';
  }
  return op.factor * PERCENT > values.maxSpeedPercent ? 'maxSpeedPercent' : null;
}

/** The name of the switch or number that refuses this job with the admin's values, or null. */
function refusingName(
  request: AudioRequest,
  values: AudioSettingValues,
): keyof AudioSettingValues | null {
  const current = new Map(Object.entries(values));
  const off = switchesOf(request).find((name) => current.get(name) === false);
  const tooMany = request.inputs.length > values.maxSources ? 'maxSources' : null;
  return (
    off ??
    tooMany ??
    request.ops.map((op) => outOfRange(op, values)).find((found) => found !== null) ??
    null
  );
}

/** For the host: the key of the setting that refuses this job, or null. */
export function audioSwitchRefusal(
  request: AudioRequest,
  values: AudioSettingValues,
): string | null {
  const name = refusingName(request, values);
  const definitions = new Map(Object.entries(convertAudioSettings.settings));
  return name === null ? null : (definitions.get(name)?.key ?? null);
}

/** The engine's own refusal: a switch that is off, or the number that was passed. */
export function audioRefusal(job: FileJob, values: AudioSettingValues): AudioFailure | null {
  const request = {
    inputs: job.inputs.map((input) => input.format),
    output: job.outputFormat,
    ops: job.ops,
  };
  const name = refusingName(request, values);
  if (name === null) {
    return null;
  }
  const max = new Map<string, unknown>(Object.entries(values)).get(name);
  return typeof max === 'number'
    ? fail(FileErrorCode.LIMIT_EXCEEDED, { limit: name, max })
    : fail(FileErrorCode.ENGINE_UNAVAILABLE);
}
