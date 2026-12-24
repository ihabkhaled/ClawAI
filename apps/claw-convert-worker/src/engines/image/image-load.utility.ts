import path from 'node:path';

import { FileErrorCode, FileFormat, type FileJobInput } from '@claw/shared-types';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { ANIMATED_OUTPUTS, METADATA_KINDS, RASTER_INPUTS } from './image.constants';
import type { FrameSize, ImageContext, ImageSource } from './image.types';
import { decodeFailure, ImageFailure } from './image-failure';
import { readFirst, readInput, writeScratch } from './image-files.utility';
import { ensureRunning, ensureWithin } from './image-guard.utility';

function corrupt(): ImageFailure {
  return new ImageFailure(FileErrorCode.SOURCE_CORRUPT);
}

/** Every size limit, checked from the header before any pixel is decoded. */
export function ensureSize(size: FrameSize, context: ImageContext): void {
  const area = size.width * size.height;
  ensureWithin('pixels', area, context.limits.maxPixels);
  ensureWithin('frames', size.frames, context.settings.maxFrames);
  if (size.frames > 1) {
    ensureWithin('totalPixels', area * size.frames, context.settings.maxTotalPixels);
  }
}

/** Decodes HEIC or BMP (which sharp cannot read) to a PNG with a local program. */
async function viaTool(
  format: FileFormat,
  source: string,
  index: number,
  context: ImageContext,
): Promise<Buffer> {
  const { job, limits } = context;
  const name = `decoded-${String(index)}`;
  const target = path.join(job.scratchDir, `${name}.png`);
  const isHeic = format === FileFormat.HEIC;
  const args = isHeic
    ? [source, target]
    : [
        ...['-nostdin', '-v', 'error', '-threads', '1'],
        ...['-protocol_whitelist', 'file', '-f', 'bmp_pipe', '-i', `file:${source}`],
        ...['-frames:v', '1', '-threads', '1', `file:${target}`],
      ];
  const result = await context.run(isHeic ? ExternalTool.HEIF_CONVERT : ExternalTool.FFMPEG, args, {
    cwd: job.scratchDir,
    timeoutMs: limits.timeoutMs,
    maxMemoryBytes: limits.maxMemoryBytes,
    maxFileBytes: limits.maxMemoryBytes,
    signal: job.signal,
  });
  if (result.status === ToolStatus.SPAWN_FAILED) {
    throw new ImageFailure(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (result.status === ToolStatus.TIMED_OUT || result.status === ToolStatus.ABORTED) {
    throw new ImageFailure(FileErrorCode.TIMEOUT);
  }
  // heif-convert numbers the files of a multi-picture HEIC; the first picture is the primary one.
  const data =
    result.status === ToolStatus.OK
      ? await readFirst(job.scratchDir, [`${name}.png`, `${name}-1.png`])
      : null;
  if (data === null) {
    throw corrupt();
  }
  return data;
}

/** A BMP header states its size; refuse a bomb before ffmpeg allocates it. */
function ensureBmpSize(data: Buffer, context: ImageContext): void {
  if (data.length < 26) {
    throw corrupt();
  }
  const core = data.readUInt32LE(14) === 12;
  const width = core ? data.readUInt16LE(18) : data.readInt32LE(18);
  const height = core ? data.readUInt16LE(20) : data.readInt32LE(22);
  ensureSize({ width: Math.abs(width), height: Math.abs(height), frames: 1 }, context);
}

/** Every `ispe` box of a HEIC states a picture size; refuse a bomb before heif-convert allocates it. */
function ensureHeicSize(data: Buffer, context: ImageContext): void {
  for (let at = data.indexOf('ispe'); at !== -1; at = data.indexOf('ispe', at + 4)) {
    if (at + 16 <= data.length) {
      const width = data.readUInt32BE(at + 8);
      const height = data.readUInt32BE(at + 12);
      ensureSize({ width, height, frames: 1 }, context);
    }
  }
}

/**
 * Decodes everything once: a truncated file has a good header and must not be half-converted.
 * Returns whether every pixel is opaque.
 */
async function ensureDecodes(
  data: Buffer,
  pages: { animated: true } | { page: number },
  context: ImageContext,
): Promise<boolean> {
  const { isOpaque } = await sharp(data, {
    failOn: 'warning',
    ...pages,
    limitInputPixels: Math.max(context.limits.maxPixels, context.settings.maxTotalPixels),
    sequentialRead: true,
  })
    .stats()
    .catch((error: unknown) => {
      throw decodeFailure(error);
    });
  return isOpaque;
}

/** The pages of a TIFF may differ in size (a scanner's portrait and landscape): one at a time. */
async function ensureTiffPages(
  data: Buffer,
  first: FrameSize,
  context: ImageContext,
): Promise<boolean> {
  let total = 0;
  let sameSize = true;
  let isOpaque = true;
  for (let page = 0; page < first.frames; page += 1) {
    ensureRunning(context.job.signal);
    const { width, height } = await sharp(data, { page, limitInputPixels: false })
      .metadata()
      .catch((error: unknown) => {
        throw decodeFailure(error);
      });
    ensureSize({ width, height, frames: 1 }, context);
    total += width * height;
    ensureWithin('totalPixels', total, context.settings.maxTotalPixels);
    sameSize &&= width === first.width && height === first.height;
    isOpaque = (await ensureDecodes(data, { page }, context)) && isOpaque;
  }
  // Frames of an animation share one size; pages that do not are fine, but cannot become one.
  if (!sameSize && ANIMATED_OUTPUTS.includes(context.job.outputFormat)) {
    throw new ImageFailure(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  return isOpaque;
}

export async function inspectImage(
  data: Buffer,
  format: FileFormat,
  context: ImageContext,
): Promise<ImageSource> {
  // Header only, so an oversized picture is refused with its number instead of a decode error.
  const meta = await sharp(data, { limitInputPixels: false })
    .metadata()
    .catch((error: unknown) => {
      throw decodeFailure(error);
    });
  const width = meta.width;
  const height = meta.pageHeight ?? meta.height;
  const frames = meta.pages ?? 1;
  ensureSize({ width, height, frames }, context);
  const isOpaque = await (meta.format === 'tiff' && frames > 1
    ? ensureTiffPages(data, { width, height, frames }, context)
    : ensureDecodes(data, { animated: true }, context));
  // heif-convert applies the turn of the file itself and copies the camera's tag, which then lies.
  const isTurned = format === FileFormat.HEIC;
  // autoOrient swaps the sides for the four quarter-turn EXIF orientations.
  const swaps = !isTurned && (meta.orientation ?? 1) >= 5;
  return {
    data,
    format,
    width: swaps ? height : width,
    height: swaps ? width : height,
    frames,
    hasAlpha: meta.hasAlpha && !isOpaque,
    isCmyk: meta.space === 'cmyk',
    isTurned,
    hasLostFrames: false,
    metadata: METADATA_KINDS.filter((kind) => Object.hasOwn(meta, kind)),
    ...(meta.xmpAsString !== undefined && { xmp: meta.xmpAsString }),
  };
}

/**
 * The bytes decide the decoder, never the label: photos saved from the web or a chat often carry
 * another picture's ending. SVG never reaches this: sharp must not parse it.
 */
export async function loadRaster(
  input: FileJobInput,
  index: number,
  context: ImageContext,
): Promise<ImageSource> {
  const data = await readInput(input.path);
  const ending = (await fileTypeFromBuffer(data).catch(() => null))?.ext ?? '';
  const format = [...RASTER_INPUTS].find(([, endings]) => endings.includes(ending))?.[0];
  if (format === undefined) {
    throw corrupt();
  }
  if (format !== FileFormat.BMP && format !== FileFormat.HEIC) {
    const source = await inspectImage(data, format, context);
    // Only the first picture of an animated PNG can be read.
    return { ...source, hasLostFrames: ending === 'apng' };
  }
  const ensureHeaderSize = format === FileFormat.BMP ? ensureBmpSize : ensureHeicSize;
  ensureHeaderSize(data, context);
  const copy = await writeScratch(
    context.job.scratchDir,
    `source-${String(index)}.${format}`,
    data,
  );
  return inspectImage(await viaTool(format, copy, index, context), format, context);
}
