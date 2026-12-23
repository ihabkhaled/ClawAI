import { stat } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode, type FileJob, type FileJobInput } from '@claw/shared-types';

import { ToolStatus } from '../../core/enums/tool-status.enum';
import { runFfmpeg } from '../../core/media/ffmpeg.utility';
import { AUDIO_OUTPUTS, DURATION_TOLERANCE_RATIO, DURATION_TOLERANCE_SEC } from './audio.constants';
import type {
  AudioEncoded,
  AudioOutputSpec,
  AudioPlan,
  AudioRender,
  AudioSettingValues,
  Outcome,
} from './audio.types';
import { encodeArgs } from './audio-args.utility';
import { smallerRender } from './audio-bitrate.utility';
import { done, fail, overLimit } from './audio-outcome.utility';
import { decodedSeconds, probeAudio, toolFailure } from './audio-probe.utility';
import { buildRender } from './audio-render.utility';
import { openSources } from './audio-source.utility';

/** Reopens the output: the right codec and container, the size and the length it should have. */
async function verify(
  job: FileJob,
  render: AudioRender,
  spec: AudioOutputSpec,
  target: string,
): Promise<Outcome<number>> {
  const probe = await probeAudio(job, target);
  const right =
    probe.ok &&
    probe.value.codec === spec.probeCodec &&
    probe.value.formatName.split(',').includes(spec.probeFormat);
  if (!right) {
    return fail(FileErrorCode.VERIFY_FAILED, { check: 'codec' });
  }
  const { size } = await stat(target);
  if (size > job.limits.maxOutputBytes) {
    return overLimit('outputBytes', job.limits.maxOutputBytes, size);
  }
  if (render.targetBytes !== null && size > render.targetBytes) {
    return fail(FileErrorCode.TARGET_SIZE_UNREACHABLE, { minBytes: size });
  }
  const tolerance = Math.max(DURATION_TOLERANCE_SEC, render.expectedSec * DURATION_TOLERANCE_RATIO);
  const seconds = await decodedSeconds(job, target, Math.ceil(render.expectedSec + tolerance) + 1);
  return !seconds.ok || Math.abs(seconds.value - render.expectedSec) > tolerance
    ? fail(FileErrorCode.VERIFY_FAILED, { check: 'duration' })
    : done(size);
}

/** The kernel stops ffmpeg at the size limit and leaves a file of exactly that size. */
async function hitSizeLimit(job: FileJob, target: string): Promise<boolean> {
  const written = await stat(target).catch(() => null);
  return (written?.size ?? 0) >= job.limits.maxOutputBytes;
}

/** Encodes, and again at a lower bitrate while the result is over the size to reach. */
async function encodeToFit(
  job: FileJob,
  render: AudioRender,
  spec: AudioOutputSpec,
  target: string,
): Promise<Outcome<number>> {
  const result = await runFfmpeg(job, encodeArgs(render, spec, target));
  if (result.status !== ToolStatus.OK) {
    return result.status === ToolStatus.FAILED && (await hitSizeLimit(job, target))
      ? fail(FileErrorCode.LIMIT_EXCEEDED, { limit: 'outputBytes', max: job.limits.maxOutputBytes })
      : toolFailure(result, FileErrorCode.CONVERSION_FAILED);
  }
  const bytes = await verify(job, render, spec, target);
  if (bytes.ok || bytes.errorCode !== FileErrorCode.TARGET_SIZE_UNREACHABLE) {
    return bytes;
  }
  const smaller = smallerRender(render, job.outputFormat, Number(bytes.errorParams?.['minBytes']));
  return smaller === null ? bytes : encodeToFit(job, smaller, spec, target);
}

/** A "smaller" file that is not smaller is no result. */
function notSmaller(plan: AudioPlan, before: number, bytes: number): boolean {
  return plan.compress !== null && plan.trim === null && plan.speed === 1 && bytes >= before;
}

/** One output file from one input, or from several joined. */
export async function encodeOutput(
  job: FileJob,
  plan: AudioPlan,
  inputs: readonly FileJobInput[],
  position: number,
  values: AudioSettingValues,
): Promise<Outcome<AudioEncoded>> {
  const spec = AUDIO_OUTPUTS.get(job.outputFormat);
  if (spec === undefined) {
    return fail(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const sources = await openSources(job, inputs);
  if (!sources.ok) {
    return sources;
  }
  const before = inputs.reduce((sum, input) => sum + input.bytes, 0);
  const render = buildRender(job, plan, sources.value, before, spec, values);
  if (!render.ok) {
    return render;
  }
  const target = path.join(job.scratchDir, `out-${String(position)}.${job.outputFormat}`);
  const bytes = await encodeToFit(job, render.value, spec, target);
  if (!bytes.ok) {
    return bytes;
  }
  if (notSmaller(plan, before, bytes.value)) {
    return fail(FileErrorCode.TARGET_SIZE_UNREACHABLE, { minBytes: bytes.value });
  }
  return done({
    output: { path: target, format: job.outputFormat, bytes: bytes.value },
    hadTags: sources.value.some((source) => source.probe.hasTags),
    isReduced: render.value.isReduced,
    notes: [...new Set(sources.value.flatMap((source) => source.notes))],
  });
}
