import { imageEngineSettings, settingValues } from '@claw/shared-convert';
import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobInput,
  type FileJobMiss,
  type FileJobOutput,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
  FileQuality,
} from '@claw/shared-types';

import { runTool } from '../../core/process/run-tool.utility';
import {
  ANIMATED_OUTPUTS,
  ICO_MAX_EDGE,
  QR_OUTPUTS,
  QUALITY_CEILING,
  RASTER_INPUTS,
  RASTER_OUTPUTS,
  SUPPORTED_OPS,
  TARGETABLE_OUTPUTS,
} from './image.constants';
import type {
  Encoded,
  EncodeRequest,
  ImageContext,
  ImageSettingValues,
  ImageSource,
  PdfPage,
  PictureOp,
  ToolRunner,
} from './image.types';
import { ImageFailure, isDiskFull } from './image-failure';
import { readInput, writeOutput } from './image-files.utility';
import { ensureEnabled, ensureRunning, ensureWithin } from './image-guard.utility';
import { encodeImage, encodeToTarget } from './image-encode.utility';
import { inspectImage, loadRaster } from './image-load.utility';
import { applyOps, openPage, openSharp } from './image-ops.utility';
import { buildIconSet } from './icon-set.utility';
import { buildIco } from './ico.utility';
import { buildPdf, verifyPdf } from './pdf.utility';
import { buildQr } from './qr.utility';
import { safeSvg } from './svg-safety.utility';
import { renderSvg } from './svg-render.utility';

function unsupported(): ImageFailure {
  return new ImageFailure(FileErrorCode.UNSUPPORTED_FORMAT);
}

function supportsPair(input: FileFormat, op: FileOp | null, output: FileFormat): boolean {
  if (op !== null && !SUPPORTED_OPS.includes(op.type)) {
    return false;
  }
  // Plain text in means "make this text a QR code".
  if (input === FileFormat.TXT) {
    return QR_OUTPUTS.includes(output) && (op === null || op.type === FileOpType.RESIZE);
  }
  if (output === FileFormat.SVG) {
    // Only a cleaned copy of an SVG; a photo is never wrapped or traced and called a vector.
    return input === FileFormat.SVG && (op === null || op.type === FileOpType.METADATA);
  }
  if (op?.type === FileOpType.MERGE && output !== FileFormat.PDF) {
    return false;
  }
  return (
    (input === FileFormat.SVG || RASTER_INPUTS.has(input)) &&
    [...RASTER_OUTPUTS, FileFormat.ICO, FileFormat.PDF, FileFormat.ZIP].includes(output)
  );
}

function pictureOps(ops: readonly FileOp[]): PictureOp[] {
  return ops.filter(
    (op): op is PictureOp =>
      op.type === FileOpType.RESIZE ||
      op.type === FileOpType.CROP ||
      op.type === FileOpType.ROTATE ||
      op.type === FileOpType.WATERMARK,
  );
}

function encodeRequest(context: ImageContext): EncodeRequest {
  const { job, settings } = context;
  const compress = job.ops.find((op) => op.type === FileOpType.COMPRESS);
  const metadata = job.ops.find((op) => op.type === FileOpType.METADATA);
  const qualities = new Map<FileQuality, number>([
    [FileQuality.LOW, settings.qualityLow],
    [FileQuality.MEDIUM, settings.qualityMedium],
    [FileQuality.HIGH, settings.qualityHigh],
  ]);
  // "Make it smaller" with no number means a real reduction, so it defaults to medium.
  const asked = compress?.quality ?? (compress ? FileQuality.MEDIUM : FileQuality.HIGH);
  if (compress?.targetBytes !== undefined && !TARGETABLE_OUTPUTS.includes(job.outputFormat)) {
    throw unsupported();
  }
  return {
    format: job.outputFormat,
    quality: qualities.get(asked) ?? settings.qualityHigh,
    keepMetadata: metadata?.keep === true,
    ...(compress?.targetBytes !== undefined && { targetBytes: compress.targetBytes }),
  };
}

/**
 * Loads one input and applies the picture ops. `dropped` says an animation lost its motion;
 * `comparable` that the picture was not drawn or enlarged here, so it may be weighed against its file.
 */
async function prepare(
  input: FileJobInput,
  index: number,
  context: ImageContext,
): Promise<{ source: ImageSource; dropped: boolean; comparable: boolean }> {
  let ops = pictureOps(context.job.ops);
  let loaded: ImageSource;
  if (input.format === FileFormat.SVG) {
    ensureEnabled(context.settings.svgEnabled);
    const { svg } = await safeSvg(await readInput(input.path), context);
    const rendered = await renderSvg(svg, ops[0], context);
    ops = rendered.consumed ? ops.slice(1) : ops;
    loaded = await inspectImage(rendered.data, FileFormat.PNG, context);
  } else {
    loaded = await loadRaster(input, index, context);
  }
  const animated = loaded.frames > 1 && ANIMATED_OUTPUTS.includes(context.job.outputFormat);
  const source = await applyOps(loaded, ops, animated, context);
  return {
    source,
    dropped: loaded.hasLostFrames || (loaded.frames > 1 && !animated),
    comparable:
      input.format !== FileFormat.SVG &&
      source.width * source.height <= loaded.width * loaded.height,
  };
}

/**
 * "Make it smaller" with no number must come out smaller than the file it came from. An unstated
 * quality is tried once more at the low one; a picture that cannot shrink is refused, never grown.
 */
async function encodeSmaller(
  input: FileJobInput,
  source: ImageSource,
  context: ImageContext,
): Promise<Encoded> {
  const request = encodeRequest(context);
  const asked = context.job.ops.some((op) => op.type === FileOpType.COMPRESS && op.quality);
  let got = Number.MAX_SAFE_INTEGER;
  for (const quality of asked
    ? [request.quality]
    : [request.quality, context.settings.qualityLow]) {
    const encoded = await encodeImage(source, { ...request, quality }, context);
    if (encoded.data.length < input.bytes) {
      return encoded;
    }
    got = Math.min(got, encoded.data.length);
  }
  throw new ImageFailure(FileErrorCode.TARGET_SIZE_UNREACHABLE, { limit: input.bytes, got });
}

async function toSvgCopy(input: FileJobInput, context: ImageContext): Promise<Encoded> {
  ensureEnabled(context.settings.svgEnabled);
  const { svg, cleaned } = await safeSvg(await readInput(input.path), context);
  await renderSvg(svg, undefined, context);
  return { data: Buffer.from(svg, 'utf8'), lossNotes: cleaned ? [FileLossNote.METADATA] : [] };
}

async function toIconBundle(
  input: FileJobInput,
  source: ImageSource,
  context: ImageContext,
): Promise<Encoded> {
  ensureEnabled(context.settings.iconsEnabled);
  if (context.job.outputFormat === FileFormat.ICO) {
    const large = Math.max(source.width, source.height) > ICO_MAX_EDGE;
    return { data: await buildIco(source.data), lossNotes: large ? [FileLossNote.QUALITY] : [] };
  }
  // The vector itself goes in the bundle only when nothing changed the picture.
  const svg =
    input.format === FileFormat.SVG && pictureOps(context.job.ops).length === 0
      ? await safeSvg(await readInput(input.path), context)
      : null;
  return {
    data: await buildIconSet(source.data, svg?.svg ?? null),
    lossNotes: svg?.cleaned ? [FileLossNote.METADATA] : [],
  };
}

async function convertOne(
  input: FileJobInput,
  index: number,
  context: ImageContext,
): Promise<Encoded> {
  const { outputFormat } = context.job;
  if (outputFormat === FileFormat.SVG) {
    return toSvgCopy(input, context);
  }
  const { source, dropped, comparable } = await prepare(input, index, context);
  const compress = context.job.ops.find((op) => op.type === FileOpType.COMPRESS);
  let encoded: Encoded;
  if (outputFormat === FileFormat.ICO || outputFormat === FileFormat.ZIP) {
    encoded = await toIconBundle(input, source, context);
  } else if (comparable && compress !== undefined && compress.targetBytes === undefined) {
    encoded = await encodeSmaller(input, source, context);
  } else {
    encoded = await encodeImage(source, encodeRequest(context), context);
  }
  return dropped
    ? { ...encoded, lossNotes: [...encoded.lossNotes, FileLossNote.ANIMATION] }
    : encoded;
}

/** The pages after the first of a multi-page TIFF. */
async function tiffPages(input: FileJobInput, context: ImageContext): Promise<PdfPage[]> {
  if (pictureOps(context.job.ops).length > 0) {
    throw unsupported();
  }
  const original = await readInput(input.path);
  const count = (await openSharp(original, false, context).metadata()).pages ?? 1;
  ensureWithin('pages', count, context.limits.maxPages);
  const pages: PdfPage[] = [];
  for (let page = 1; page < count; page += 1) {
    ensureRunning(context.job.signal);
    const { data, info } = await openPage(original, page, context)
      .png()
      .toBuffer({ resolveWithObject: true });
    pages.push({ data, isJpeg: false, width: info.width, height: info.height });
  }
  return pages;
}

/** The pictures of one input as PDF pages: every page of a TIFF, the first frame of the rest. */
async function pdfPages(
  input: FileJobInput,
  index: number,
  context: ImageContext,
): Promise<{ pages: PdfPage[]; lossNotes: FileLossNote[] }> {
  const { source, dropped } = await prepare(input, index, context);
  // Asked to shrink, every page is re-encoded as JPEG.
  const compress = context.job.ops.find((op) => op.type === FileOpType.COMPRESS);
  const isJpeg = [compress !== undefined, source.format === FileFormat.JPG].includes(true);
  const { targetBytes, ...asked } = encodeRequest(context);
  const request = {
    ...asked,
    ...(targetBytes !== undefined && { quality: QUALITY_CEILING }),
    format: isJpeg ? FileFormat.JPG : FileFormat.PNG,
    asSrgb: true,
  };
  const encoded = await encodeImage(source, request, context);
  const pages = [{ data: encoded.data, isJpeg, width: source.width, height: source.height }];
  if (!dropped) {
    return { pages, lossNotes: encoded.lossNotes };
  }
  return source.format === FileFormat.TIFF
    ? { pages: [...pages, ...(await tiffPages(input, context))], lossNotes: encoded.lossNotes }
    : { pages, lossNotes: [...encoded.lossNotes, FileLossNote.ANIMATION] };
}

/** The same pages with every picture at this quality. */
async function buildSmallerPdf(
  pages: readonly PdfPage[],
  quality: number,
  context: ImageContext,
): Promise<Buffer> {
  const smaller: PdfPage[] = [];
  for (const page of pages) {
    ensureRunning(context.job.signal);
    const pipeline = openSharp(page.data, false, context).flatten({ background: '#ffffff' });
    const data = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
    smaller.push({ ...page, data, isJpeg: true });
  }
  return buildPdf(smaller);
}

async function toPdf(context: ImageContext): Promise<FileJobResult> {
  ensureEnabled(context.settings.pdfEnabled);
  const { job, limits } = context;
  const merge = job.ops.find((op) => op.type === FileOpType.MERGE);
  const order = merge?.order ?? job.inputs.map((_, index) => index + 1);
  ensureWithin('pages', order.length, limits.maxPages);
  // Every picture exactly once: an order that leaves one out would lose it without a word.
  if (order.length !== job.inputs.length || new Set(order).size !== order.length) {
    throw new ImageFailure(FileErrorCode.SOURCE_MISSING, {
      limit: job.inputs.length,
      got: order.length,
    });
  }
  const pages: PdfPage[] = [];
  const notes = new Set<FileLossNote>();
  for (const position of order) {
    const input = job.inputs[position - 1];
    if (input === undefined) {
      throw new ImageFailure(FileErrorCode.SOURCE_MISSING);
    }
    ensureRunning(job.signal);
    const built = await pdfPages(input, pages.length, context);
    pages.push(...built.pages);
    ensureWithin('pages', pages.length, limits.maxPages);
    for (const note of built.lossNotes) {
      notes.add(note);
    }
  }
  const targetBytes = encodeRequest(context).targetBytes;
  const data =
    targetBytes === undefined
      ? await buildPdf(pages)
      : await encodeToTarget(targetBytes, context, (quality) =>
          buildSmallerPdf(pages, quality, context),
        );
  await verifyPdf(data, pages.length);
  ensureWithin('outputBytes', data.length, limits.maxOutputBytes);
  const output = await writeOutput(job.scratchDir, 'images.pdf', FileFormat.PDF, data);
  return { ok: true, outputs: [output], lossNotes: [...notes] };
}

async function toQr(context: ImageContext): Promise<FileJobResult> {
  ensureEnabled(context.settings.qrEnabled);
  const { job } = context;
  const [input, ...others] = job.inputs;
  if (input === undefined || others.length > 0) {
    throw unsupported();
  }
  const resize = job.ops.find((op) => op.type === FileOpType.RESIZE);
  const data = await buildQr(
    await readInput(input.path),
    job.outputFormat,
    resize?.width ?? resize?.height,
    context,
  );
  const name = `qr-code.${job.outputFormat}`;
  return { ok: true, outputs: [await writeOutput(job.scratchDir, name, job.outputFormat, data)] };
}

function failure(error: unknown): Omit<FileJobMiss, 'inputIndex'> {
  if (!(error instanceof ImageFailure)) {
    return { errorCode: isDiskFull(error) ? FileErrorCode.BUSY : FileErrorCode.CONVERSION_FAILED };
  }
  return {
    errorCode: error.errorCode,
    ...(error.errorParams && { errorParams: error.errorParams }),
  };
}

function outputName(format: FileFormat, index: number): string {
  const stem = format === FileFormat.ZIP ? 'favicon-pack' : 'image';
  return `${stem}-${String(index + 1)}.${format}`;
}

/** Independent outputs: one bad picture is listed as missed; the others are still delivered. */
async function convertEach(context: ImageContext): Promise<FileJobResult> {
  const { job, limits } = context;
  ensureWithin('outputFiles', job.inputs.length, limits.maxOutputFiles);
  const outputs: FileJobOutput[] = [];
  const missed: FileJobMiss[] = [];
  const notes = new Set<FileLossNote>();
  let firstFailure: unknown = null;
  for (const [index, input] of job.inputs.entries()) {
    ensureRunning(job.signal);
    try {
      const { data, lossNotes } = await convertOne(input, index, context);
      ensureWithin('outputBytes', data.length, limits.maxOutputBytes);
      const name = outputName(job.outputFormat, index);
      const written = await writeOutput(job.scratchDir, name, job.outputFormat, data);
      outputs.push({ ...written, sources: [index] });
      for (const note of lossNotes) {
        notes.add(note);
      }
    } catch (error: unknown) {
      firstFailure ??= error;
      missed.push({ inputIndex: index, ...failure(error) });
    }
  }
  const [first, ...rest] = outputs;
  if (first === undefined) {
    return { ok: false, ...failure(firstFailure) };
  }
  return {
    ok: true,
    outputs: [first, ...rest],
    lossNotes: [...notes],
    ...(missed.length > 0 && { missed }),
  };
}

async function runImageJob(context: ImageContext): Promise<FileJobResult> {
  const { job, limits, settings } = context;
  ensureEnabled(settings.enabled);
  ensureRunning(job.signal);
  if (job.inputs.length === 0) {
    throw new ImageFailure(FileErrorCode.SOURCE_MISSING);
  }
  const total = job.inputs.reduce((sum, input) => sum + input.bytes, 0);
  ensureWithin('inputBytes', total, limits.maxInputBytes);
  const supported = job.inputs.every((input) =>
    [null, ...job.ops].every((op) => supportsPair(input.format, op, job.outputFormat)),
  );
  if (!supported) {
    throw unsupported();
  }
  if (job.inputs.some((input) => input.format === FileFormat.TXT)) {
    return toQr(context);
  }
  return job.outputFormat === FileFormat.PDF ? toPdf(context) : convertEach(context);
}

export function createImageEngine(
  settings: ImageSettingValues = settingValues(imageEngineSettings),
  run: ToolRunner = runTool,
): FileEngine {
  return {
    id: FileEngineId.IMAGE,
    supports: supportsPair,
    run: async (job: FileJob) => {
      try {
        return await runImageJob({ job, limits: job.limits, settings, run });
      } catch (error: unknown) {
        return { ok: false, ...failure(error) };
      }
    },
  };
}
