import {
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobMiss,
  type FileJobOutput,
  type FileJobResult,
  FileLossNote,
} from '@claw/shared-types';

import {
  CONTAINER_OUTPUTS,
  FRAME_OUTPUTS,
  IMAGE_DEMUXERS,
  SUBTITLE_FORMATS,
  VIDEO_INPUTS,
} from '../constants/video.constants';
import type {
  VideoContext,
  VideoProduct,
  VideoSettingValues,
  VideoSource,
  Visual,
} from '../types/video.types';
import { renderVideo } from './video-encode.utility';
import {
  cleanSubtitles,
  exportAudio,
  exportFrames,
  exportGif,
  exportSubtitles,
} from './video-export.utility';
import { assertJoinable, joinOrder, joinVideos } from './video-join.utility';
import { supportedOutput } from './video-options.utility';
import {
  assertCropInside,
  assertSpeed,
  assertSwitches,
  spanOf,
  splitSpans,
  toPlan,
} from './video-plan.utility';
import { removeStem } from './video-files.utility';
import { openVideo } from './video-probe.utility';
import { failedCheck, overLimit, refuse, VideoRefusal } from './video-refusal.utility';
import { assertDeliverable } from './video-verify.utility';

/** Ops that only make sense for one kind of output are refused elsewhere, never ignored. */
function assertOpsFitOutput(context: VideoContext): void {
  const { plan, job } = context;
  const container = CONTAINER_OUTPUTS.has(job.outputFormat);
  if (plan.frames && !FRAME_OUTPUTS.has(job.outputFormat)) {
    failedCheck('frames');
  }
  if ((plan.split ?? plan.compress) && !container) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (plan.split && plan.compress) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
}

async function splitVideo(
  context: VideoContext,
  source: VideoSource,
  stem: string,
  everySec: number,
): Promise<VideoProduct> {
  const { job, plan, settings } = context;
  const max = Math.min(settings.maxSplitParts, job.limits.maxOutputFiles);
  const outputs: FileJobOutput[] = [];
  const lossNotes: FileLossNote[] = [];
  for (const [index, span] of splitSpans(spanOf(plan, source), everySec, max).entries()) {
    const part = `part-${String(index + 1).padStart(3, '0')}`;
    const done = await renderVideo(context, source, span, `${stem}-${part}`, null);
    outputs.push({ ...done.output, suggestedName: part });
    assertDeliverable(job, outputs);
    lossNotes.push(...done.lossNotes);
  }
  return { outputs, lossNotes };
}

function stemOf(inputIndex: number): string {
  return `video-${String(inputIndex + 1)}`;
}

/** Everything one source video turns into. */
async function renderSource(
  context: VideoContext,
  source: VideoSource,
  subtitlePath: string | null,
): Promise<VideoProduct> {
  const { job, plan } = context;
  const format = job.outputFormat;
  const stem = stemOf(source.inputIndex);
  assertCropInside(plan, source);
  const every = plan.split?.every;
  if (every !== undefined) {
    return splitVideo(context, source, stem, every);
  }
  const span = spanOf(plan, source);
  if (CONTAINER_OUTPUTS.has(format)) {
    const done = await renderVideo(context, source, span, stem, subtitlePath);
    return { outputs: [done.output], lossNotes: done.lossNotes };
  }
  if (format === FileFormat.GIF) {
    const output = await exportGif(context, source, span, stem);
    return { outputs: [output], lossNotes: [FileLossNote.QUALITY] };
  }
  if (FRAME_OUTPUTS.has(format)) {
    // Nothing new to see once the pictures have stopped.
    const end = Math.max(span.start, Math.min(span.end, source.pictureEndSec));
    const outputs = await exportFrames(context, source, { start: span.start, end }, stem);
    return { outputs, lossNotes: [] };
  }
  if (SUBTITLE_FORMATS.has(format)) {
    return exportSubtitles(context, source, span, stem);
  }
  const done = await exportAudio(context, source, span, stem);
  return { outputs: [done.output], lossNotes: done.lossNotes };
}

/** Independent inputs: each is delivered or listed as missed; all missed is a failure. */
async function renderBatch(context: VideoContext, visuals: Visual[]): Promise<VideoProduct> {
  const outputs: FileJobOutput[] = [];
  const lossNotes: FileLossNote[] = [];
  const missed: FileJobMiss[] = [];
  let firstRefusal: VideoRefusal | null = null;
  for (const { input, index } of visuals) {
    try {
      const source = await openVideo(context.job, input, index, context.notes);
      const product = await renderSource(context, source, null);
      outputs.push(...product.outputs.map((output) => ({ ...output, sources: [index] })));
      lossNotes.push(...product.lossNotes);
    } catch (error: unknown) {
      if (!(error instanceof VideoRefusal) || visuals.length === 1) {
        throw error;
      }
      firstRefusal ??= error;
      const { errorCode, errorParams } = error;
      missed.push({ inputIndex: index, errorCode, ...(errorParams && { errorParams }) });
      await removeStem(context.job.scratchDir, stemOf(index));
    }
    assertDeliverable(context.job, outputs);
  }
  if (outputs.length === 0 && firstRefusal) {
    throw firstRefusal;
  }
  return { outputs, lossNotes, missed };
}

async function renderJoined(context: VideoContext, visuals: Visual[]): Promise<VideoProduct> {
  assertJoinable(context.plan);
  if (!CONTAINER_OUTPUTS.has(context.job.outputFormat)) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const max = context.settings.maxMergeInputs;
  if (visuals.length > max) {
    overLimit('mergeInputs', visuals.length, max);
  }
  const sources: VideoSource[] = [];
  for (const { input, index } of visuals) {
    sources.push(await openVideo(context.job, input, index, context.notes));
  }
  return joinVideos(context, joinOrder(sources, context.plan.merge?.order));
}

/** Attached subtitles go into one video whose timeline does not move. */
async function renderWithSubtitles(
  context: VideoContext,
  visuals: Visual[],
  subtitles: readonly FileJobInput[],
): Promise<VideoProduct> {
  const { plan, job } = context;
  const [subtitle, ...more] = subtitles;
  const [visual, ...others] = visuals;
  const moves = plan.trim ?? plan.split ?? plan.speed ?? plan.merge;
  if (!subtitle || !visual || more.length > 0 || others.length > 0 || moves) {
    return refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (!CONTAINER_OUTPUTS.has(job.outputFormat) || !VIDEO_INPUTS.has(visual.input.format)) {
    return refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const source = await openVideo(job, visual.input, visual.index, context.notes);
  const cues = await cleanSubtitles(context, subtitle, source.durationSec);
  return renderSource(context, source, cues);
}

function toResult(product: VideoProduct, notes: ReadonlySet<string>): FileJobResult {
  const [first, ...rest] = product.outputs;
  if (first === undefined) {
    return { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
  }
  const lossNotes = [...new Set(product.lossNotes)];
  return {
    ok: true,
    outputs: [first, ...rest],
    ...(lossNotes.length > 0 && { lossNotes }),
    ...(product.missed && product.missed.length > 0 && { missed: product.missed }),
    ...(notes.size > 0 && { info: { notes: [...notes] } }),
  };
}

export async function runVideoJob(
  job: FileJob,
  settings: VideoSettingValues,
): Promise<FileJobResult> {
  const context: VideoContext = { job, settings, plan: toPlan(job.ops), notes: new Set() };
  const subtitles = job.inputs.filter((input) => SUBTITLE_FORMATS.has(input.format));
  const visuals = job.inputs
    .map((input, index) => ({ input, index }))
    .filter(({ input }) => !SUBTITLE_FORMATS.has(input.format));
  const known = ({ input }: Visual): boolean =>
    VIDEO_INPUTS.has(input.format) || IMAGE_DEMUXERS.has(input.format);
  if (!visuals.every(known) || !supportedOutput(job.outputFormat)) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (visuals.length === 0) {
    refuse(FileErrorCode.SOURCE_MISSING);
  }
  const images = visuals.some(({ input }) => IMAGE_DEMUXERS.has(input.format));
  assertSwitches(context.plan, job.outputFormat, settings, {
    subtitleInput: subtitles.length > 0,
    images,
  });
  assertSpeed(context.plan, settings);
  assertOpsFitOutput(context);
  if (subtitles.length > 0) {
    return toResult(await renderWithSubtitles(context, visuals, subtitles), context.notes);
  }
  if (images || context.plan.merge) {
    if (context.plan.merge && visuals.length < 2) {
      refuse(FileErrorCode.SOURCE_MISSING);
    }
    return toResult(await renderJoined(context, visuals), context.notes);
  }
  return toResult(await renderBatch(context, visuals), context.notes);
}
