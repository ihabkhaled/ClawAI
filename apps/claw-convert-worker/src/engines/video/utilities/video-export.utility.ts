import { FileErrorCode, FileFormat, type FileJobOutput, FileLossNote } from '@claw/shared-types';

import { MS_PER_SECOND } from '../../../core/constants/process.constants';
import {
  AUDIO_CODEC_ARGS,
  SEEK_MARGIN_SEC,
  SUBTITLE_FORMATS,
  TEXT_SUBTITLE_CODECS,
} from '../constants/video.constants';
import type {
  Span,
  SubtitleCue,
  VideoContext,
  VideoProduct,
  VideoSource,
} from '../types/video.types';
import { parseCues, shiftCues, writeSrt, writeVtt } from './subtitle.utility';
import { lengthOf, outputArgs, spanInput } from './video-encode.utility';
import { readText, readUtf8, scratchPath, sizeOf, writeText } from './video-files.utility';
import { audioFilters, chained, videoFilters } from './video-filter.utility';
import { frameTimes } from './video-plan.utility';
import { failedCheck, ffmpegOrRefuse, overLimit, refuse } from './video-refusal.utility';
import { assertDeliverable, verifiedOutput } from './video-verify.utility';

export async function exportGif(
  context: VideoContext,
  source: VideoSource,
  span: Span,
  stem: string,
): Promise<FileJobOutput> {
  const { job, plan, settings } = context;
  if (span.start >= source.pictureEndSec) {
    overLimit('startSec', span.start, source.pictureEndSec);
  }
  // The sound may go on after the last picture; a GIF has only the pictures.
  const shown = { start: span.start, end: Math.min(span.end, source.pictureEndSec) };
  const durationSec = lengthOf(context, shown);
  if (durationSec > settings.gifMaxDurationSec) {
    overLimit('gifDurationSec', durationSec, settings.gifMaxDurationSec);
  }
  const chain = [
    ...videoFilters(plan, { ...source, clear: false }, job.limits.maxVideoHeight),
    `fps=${String(settings.gifFps)}`,
    `scale=w='min(iw,${String(settings.gifMaxWidth)})':h=-2:flags=lanczos`,
    'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse',
  ];
  const target = scratchPath(job.scratchDir, stem, FileFormat.GIF);
  await ffmpegOrRefuse(job, [
    '-filter_threads',
    '1',
    ...spanInput(source, shown),
    '-map',
    '0:V:0',
    '-an',
    '-sn',
    '-vf',
    chained(chain),
    '-loop',
    '0',
    ...outputArgs(context, FileFormat.GIF, target),
  ]);
  return verifiedOutput(job, target, { format: FileFormat.GIF, durationSec });
}

export async function exportFrames(
  context: VideoContext,
  source: VideoSource,
  span: Span,
  stem: string,
): Promise<FileJobOutput[]> {
  const { job, plan, settings } = context;
  const format = job.outputFormat;
  const max = Math.min(settings.maxFrames, job.limits.maxOutputFiles);
  const times = frameTimes(plan, source, span, max);
  // Speed changes timestamps, not the picture, so it has no place in a still.
  const look = { ...source, clear: source.clear && format === FileFormat.JPG };
  const filters = chained(
    videoFilters({ ...plan, speed: undefined }, look, job.limits.maxVideoHeight),
  );
  const codec = format === FileFormat.JPG ? ['-c:v', 'mjpeg', '-q:v', '2'] : ['-c:v', 'png'];
  const outputs: FileJobOutput[] = [];
  for (const [index, time] of times.entries()) {
    const number = String(index + 1).padStart(3, '0');
    const target = scratchPath(job.scratchDir, `${stem}-frame-${number}`, format);
    // What a player shows at that moment: the last picture that has started.
    const shown = source.pictureTimes.reduce(
      (last, start) => (start <= time + SEEK_MARGIN_SEC ? start : last),
      0,
    );
    const at = Math.max(0, shown - SEEK_MARGIN_SEC);
    await ffmpegOrRefuse(job, [
      '-filter_threads',
      '1',
      ...spanInput(source, { start: at, end: source.durationSec }),
      '-map',
      '0:V:0',
      '-an',
      '-sn',
      '-dn',
      '-frames:v',
      '1',
      '-vf',
      filters,
      ...codec,
      '-map_metadata',
      '-1',
      '-f',
      'image2',
      '-update',
      '1',
      `file:${target}`,
    ]);
    outputs.push(
      await verifiedOutput(job, target, { format, durationSec: null }, `frame-${number}`),
    );
    assertDeliverable(job, outputs);
  }
  return outputs;
}

export async function exportAudio(
  context: VideoContext,
  source: VideoSource,
  span: Span,
  stem: string,
): Promise<{ output: FileJobOutput; lossNotes: FileLossNote[] }> {
  const { job, plan } = context;
  const format = job.outputFormat;
  if (source.audioCodec === null || plan.mute) {
    refuse(FileErrorCode.NO_AUDIO_TRACK);
  }
  const filters = audioFilters(plan, format);
  const copy = format === FileFormat.M4A && source.audioCodec === 'aac' && filters.length === 0;
  const codec = copy ? ['-c:a', 'copy'] : (AUDIO_CODEC_ARGS.get(format) ?? []);
  const target = scratchPath(job.scratchDir, stem, format);
  await ffmpegOrRefuse(job, [
    ...spanInput(source, span),
    '-map',
    '0:a:0',
    '-vn',
    '-sn',
    ...(filters.length > 0 ? ['-af', filters.join(',')] : []),
    ...codec,
    ...outputArgs(context, format, target),
  ]);
  const durationSec = lengthOf(context, span);
  const output = await verifiedOutput(job, target, { format, durationSec });
  const lossless = copy || format === FileFormat.WAV || format === FileFormat.FLAC;
  return { output, lossNotes: lossless ? [] : [FileLossNote.QUALITY] };
}

async function writeSubtitles(
  context: VideoContext,
  cues: readonly SubtitleCue[],
  format: FileFormat,
  stem: string,
): Promise<string> {
  const target = scratchPath(context.job.scratchDir, stem, format);
  await writeText(target, format === FileFormat.VTT ? writeVtt(cues) : writeSrt(cues));
  return target;
}

/** The kind of file each container's track is filled from without losing a word. */
function trackSource(output: FileFormat, cues: readonly SubtitleCue[]): FileFormat {
  if (output === FileFormat.MKV) {
    return FileFormat.SRT;
  }
  // On the way to an MP4, ffmpeg takes `<3 or >` for a tag in SRT and doubles braces from VTT.
  const hasBraces = cues.some((cue) => /[{}]/u.test(cue.text));
  return output !== FileFormat.WEBM && hasBraces ? FileFormat.SRT : FileFormat.VTT;
}

/**
 * A subtitle file the user attached, parsed and written again by us, so no styling, embedded
 * font or odd syntax reaches ffmpeg.
 */
export async function cleanSubtitles(
  context: VideoContext,
  input: { path: string; format: FileFormat },
  durationSec: number,
): Promise<string> {
  const { job, settings } = context;
  if (!SUBTITLE_FORMATS.has(input.format)) {
    refuse(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const bytes = await sizeOf(input.path);
  if (bytes > settings.maxSubtitleBytes) {
    overLimit('subtitleBytes', bytes, settings.maxSubtitleBytes);
  }
  const cues = parseCues(await readText(input.path), job.limits.maxEntries);
  if (cues.length === 0) {
    refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  if (cues.length > job.limits.maxEntries) {
    overLimit('subtitleCues', cues.length, job.limits.maxEntries);
  }
  // A line after the end would make the whole file longer than its picture and sound.
  const shown = shiftCues(cues, 0, durationSec * MS_PER_SECOND);
  if (shown.length === 0) {
    failedCheck('subtitleTimes');
  }
  return writeSubtitles(context, shown, trackSource(job.outputFormat, shown), 'attached-subtitles');
}

/** The first text subtitle track. Picture subtitles would need OCR, so they are refused. */
export async function exportSubtitles(
  context: VideoContext,
  source: VideoSource,
  span: Span,
  stem: string,
): Promise<VideoProduct> {
  const { job } = context;
  const format = job.outputFormat;
  if (source.subtitleCodecs.length === 0) {
    refuse(FileErrorCode.NO_SUBTITLE_TRACK);
  }
  const track = source.subtitleCodecs.findIndex((codec) => TEXT_SUBTITLE_CODECS.has(codec));
  if (track === -1) {
    refuse(FileErrorCode.UNSUPPORTED_SOURCE, { check: 'imageSubtitles' });
  }
  const codec = source.subtitleCodecs.at(track) ?? '';
  const isVtt = codec === 'webvtt';
  const rawFormat = isVtt ? FileFormat.VTT : FileFormat.SRT;
  const raw = scratchPath(job.scratchDir, `${stem}-raw`, rawFormat);
  await ffmpegOrRefuse(job, [
    ...spanInput(source, { start: 0, end: source.durationSec }),
    '-map',
    `0:s:${String(track)}`,
    '-c:s',
    isVtt || codec === 'subrip' ? 'copy' : 'srt',
    '-f',
    isVtt ? 'webvtt' : 'srt',
    `file:${raw}`,
  ]);
  const all = parseCues(await readUtf8(raw), job.limits.maxEntries);
  if (all.length > job.limits.maxEntries) {
    overLimit('subtitleCues', all.length, job.limits.maxEntries);
  }
  const cues = shiftCues(all, span.start * MS_PER_SECOND, span.end * MS_PER_SECOND);
  if (cues.length === 0) {
    refuse(FileErrorCode.NO_SUBTITLE_TRACK);
  }
  const target = await writeSubtitles(context, cues, format, stem);
  const output = await verifiedOutput(job, target, { format, durationSec: null });
  return { outputs: [output], lossNotes: [FileLossNote.FORMATTING] };
}
