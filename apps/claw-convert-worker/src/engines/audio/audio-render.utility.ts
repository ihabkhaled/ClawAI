import { FileErrorCode, FileFormat, type FileJob, FileQuality } from '@claw/shared-types';

import { DURATION_TOLERANCE_SEC, LOSSLESS_CODEC, PCM_BYTES_PER_SAMPLE } from './audio.constants';
import type {
  AudioOutputSpec,
  AudioPlan,
  AudioProbe,
  AudioRender,
  AudioSettingValues,
  AudioSource,
  Outcome,
} from './audio.types';
import { firstBitrate, lowestBitrate, sampleRateFor } from './audio-bitrate.utility';
import { done, fail, overLimit } from './audio-outcome.utility';

function trimWindow(plan: AudioPlan, totalSec: number): Outcome<AudioRender['trim']> {
  if (plan.trim === null) {
    return done(null);
  }
  const { startSec = 0, endSec = totalSec } = plan.trim;
  if (!(startSec >= 0 && startSec < totalSec)) {
    return overLimit('trimStartSec', totalSec, startSec);
  }
  if (!(endSec > startSec && endSec <= totalSec + DURATION_TOLERANCE_SEC)) {
    return overLimit('trimEndSec', totalSec, endSec);
  }
  return done({ startSec, endSec: Math.min(endSec, totalSec) });
}

function isReduced(
  source: AudioProbe,
  spec: AudioOutputSpec,
  rate: number,
  channels: number,
): boolean {
  return (
    source.sampleRate > rate ||
    source.channels > channels ||
    source.bits > spec.maxBits ||
    (spec.hasBitrate && LOSSLESS_CODEC.test(source.codec ?? ''))
  );
}

/**
 * The size not to pass: the asked one, or the size of what came in when the user said "smaller". Then
 * only a high quality that was asked for stands in the way of a lower bitrate.
 */
function sizeToReach(plan: AudioPlan, sourceBytes: number): number | null {
  const { compress } = plan;
  if (compress === null || compress.targetBytes !== undefined) {
    return compress?.targetBytes ?? null;
  }
  const isWhole = plan.trim === null && plan.speed === 1;
  return isWhole && compress.quality !== FileQuality.HIGH ? sourceBytes - 1 : null;
}

/** Everything one encode needs, checked against the job's limits before anything is written. */
export function buildRender(
  job: FileJob,
  plan: AudioPlan,
  sources: readonly AudioSource[],
  sourceBytes: number,
  spec: AudioOutputSpec,
  values: AudioSettingValues,
): Outcome<AudioRender> {
  const totalSec = sources.reduce((sum, source) => sum + source.durationSec, 0);
  const trim = trimWindow(plan, totalSec);
  if (!trim.ok) {
    return trim;
  }
  const keptSec = trim.value === null ? totalSec : trim.value.endSec - trim.value.startSec;
  const expectedSec = keptSec / plan.speed;
  if (!spec.hasBitrate && plan.compress !== null) {
    return fail(FileErrorCode.TARGET_SIZE_UNREACHABLE, { format: job.outputFormat });
  }
  const channels = sources.some((source) => source.probe.channels !== 1) ? 2 : 1;
  const bitrateKbps = spec.hasBitrate
    ? firstBitrate(plan, job.outputFormat, channels, values, expectedSec)
    : null;
  const bestRate = Math.max(...sources.map((source) => source.probe.sampleRate));
  const sampleRate = sampleRateFor(job.outputFormat, bestRate, channels, bitrateKbps);
  const pcmBytes = expectedSec * sampleRate * channels * PCM_BYTES_PER_SAMPLE;
  if (job.outputFormat === FileFormat.WAV && pcmBytes > job.limits.maxOutputBytes) {
    return overLimit('outputBytes', job.limits.maxOutputBytes, pcmBytes);
  }
  return done({
    sources,
    trim: trim.value,
    gainDb: plan.gainDb,
    speed: plan.speed,
    keepMetadata: plan.keepMetadata,
    sampleRate,
    channels,
    bitrateKbps,
    targetBytes: sizeToReach(plan, sourceBytes),
    minBitrateKbps: lowestBitrate(job.outputFormat, channels, values),
    isReduced:
      plan.compress !== null ||
      sources.some((source) => isReduced(source.probe, spec, sampleRate, channels)),
    expectedSec,
  });
}
