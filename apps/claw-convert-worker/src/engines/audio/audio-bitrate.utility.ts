import { FileFormat, FileQuality } from '@claw/shared-types';

import {
  BITRATE_STEPS,
  BITS_PER_BYTE,
  MONO_MAX_KBPS,
  OPUS_SAMPLE_RATE,
  SAMPLE_RATES,
  TARGET_SIZE_MARGIN,
  UNITS_PER_KILO,
  VORBIS_FULL_RATE_KBPS,
  VORBIS_LOW_SAMPLE_RATE,
  VORBIS_MIN_KBPS,
  VORBIS_SAMPLE_RATE,
} from './audio.constants';
import type { AudioPlan, AudioRender, AudioSettingValues } from './audio.types';

/** Moves a bitrate into what the encoder takes instead of refusing. */
function accepted(format: FileFormat, channels: number, kbps: number): number {
  const most = channels === 1 ? (MONO_MAX_KBPS.get(format) ?? kbps) : kbps;
  return Math.max(Math.min(kbps, most), format === FileFormat.OGG ? VORBIS_MIN_KBPS : 0);
}

export function lowestBitrate(
  format: FileFormat,
  channels: number,
  values: AudioSettingValues,
): number {
  return accepted(format, channels, values.minBitrateKbps);
}

export function sampleRateFor(
  format: FileFormat,
  sourceRate: number,
  channels: number,
  bitrateKbps: number | null,
): number {
  if (format === FileFormat.OPUS) {
    return OPUS_SAMPLE_RATE;
  }
  const known = SAMPLE_RATES.has(sourceRate) ? sourceRate : OPUS_SAMPLE_RATE;
  if (format !== FileFormat.OGG) {
    return known;
  }
  return channels > 1 && (bitrateKbps ?? VORBIS_FULL_RATE_KBPS) < VORBIS_FULL_RATE_KBPS
    ? VORBIS_LOW_SAMPLE_RATE
    : Math.max(VORBIS_SAMPLE_RATE, known);
}

/** The bitrate a quality means, or the highest that should fit a target size. */
export function firstBitrate(
  plan: AudioPlan,
  format: FileFormat,
  channels: number,
  values: AudioSettingValues,
  seconds: number,
): number {
  const { compress } = plan;
  const usual = format === FileFormat.OPUS ? values.mediumBitrateKbps : values.defaultBitrateKbps;
  if (compress === null) {
    return accepted(format, channels, usual);
  }
  if (compress.targetBytes === undefined) {
    const byQuality = new Map<FileQuality, number>([
      [FileQuality.LOW, values.lowBitrateKbps],
      [FileQuality.MEDIUM, values.mediumBitrateKbps],
      [FileQuality.HIGH, values.defaultBitrateKbps],
    ]);
    const kbps = byQuality.get(compress.quality ?? FileQuality.MEDIUM) ?? usual;
    return accepted(format, channels, kbps);
  }
  const fits =
    (compress.targetBytes * BITS_PER_BYTE * TARGET_SIZE_MARGIN) / seconds / UNITS_PER_KILO;
  const step = BITRATE_STEPS.find((value) => value <= Math.min(fits, usual)) ?? 0;
  return Math.max(accepted(format, channels, step), lowestBitrate(format, channels, values));
}

/**
 * The next try when an output came out `bytes` large: encoders pass the asked bitrate on some
 * sounds. Null when there is no lower one, so `bytes` is the honest smallest size.
 */
export function smallerRender(
  render: AudioRender,
  format: FileFormat,
  bytes: number,
): AudioRender | null {
  const { bitrateKbps, targetBytes, minBitrateKbps, channels, sampleRate } = render;
  if (bitrateKbps === null || targetBytes === null || bitrateKbps <= minBitrateKbps) {
    return null;
  }
  const wanted = (bitrateKbps * targetBytes) / bytes;
  const step = BITRATE_STEPS.find((value) => value < bitrateKbps && value <= wanted) ?? 0;
  const next = Math.max(step, minBitrateKbps);
  return {
    ...render,
    bitrateKbps: next,
    sampleRate: sampleRateFor(format, sampleRate, channels, next),
  };
}
