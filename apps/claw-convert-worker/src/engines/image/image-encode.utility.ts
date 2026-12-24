import { FileErrorCode, FileFormat, FileLossNote } from '@claw/shared-types';
import sharp, { type GifOptions, type Metadata, type Sharp } from 'sharp';

import {
  GIF_COLOURS,
  GIF_FRAME_ERROR,
  OPAQUE_OUTPUTS,
  QUALITY_CEILING,
  QUALITY_FLOOR,
  WEBP_MAX_EDGE,
} from './image.constants';
import type { Encoded, EncodeRequest, ImageContext, ImageSource } from './image.types';
import { ImageFailure } from './image-failure';
import { ensureRunning, ensureVerified, ensureWithin, overLimit } from './image-guard.utility';
import { openSharp } from './image-ops.utility';
import { provenanceXmp } from './provenance.utility';

/** An uncompressed 24-bit BMP: sharp cannot write one. */
async function bmp(pipeline: Sharp, context: ImageContext): Promise<Buffer> {
  const { data, info } = await pipeline
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const stride = Math.ceil((info.width * 3) / 4) * 4;
  const size = 54 + stride * info.height;
  ensureWithin('outputBytes', size, context.limits.maxOutputBytes);
  const file = Buffer.alloc(size);
  file.write('BM', 0);
  file.writeUInt32LE(size, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(info.width, 18);
  file.writeInt32LE(info.height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  file.writeUInt32LE(stride * info.height, 34);
  for (let y = 0; y < info.height; y += 1) {
    const row = 54 + (info.height - 1 - y) * stride;
    for (let x = 0; x < info.width; x += 1) {
      const from = (y * info.width + x) * info.channels;
      file.writeUInt8(data.readUInt8(from + 2), row + x * 3);
      file.writeUInt8(data.readUInt8(from + 1), row + x * 3 + 1);
      file.writeUInt8(data.readUInt8(from), row + x * 3 + 2);
    }
  }
  return file;
}

/** Location and device data are dropped unless asked to stay; colour profile and provenance stay. */
function withMetadata(pipeline: Sharp, source: ImageSource, request: EncodeRequest): void {
  // Without its profile a wide-gamut photo looks washed out, so there the pixels become sRGB.
  const asSrgb = request.asSrgb === true || request.format === FileFormat.GIF || source.isCmyk;
  if (!asSrgb) {
    pipeline.keepIccProfile();
  }
  if (request.keepMetadata) {
    pipeline.keepExif().keepXmp();
    return;
  }
  const provenance = provenanceXmp(source.xmp);
  if (provenance !== null) {
    pipeline.withXmp(provenance);
  }
}

/** Fewer colours, and more difference allowed between frames, as the quality goes down. */
function gifOptions(quality: number): GifOptions {
  const loss = 1 - quality / 100;
  const colours = GIF_COLOURS.find(([from]) => quality >= from)?.[1] ?? 2;
  return {
    colours,
    interFrameMaxError: Math.round(loss * GIF_FRAME_ERROR),
    dither: quality / 100,
  };
}

/** A small TIFF is a JPEG inside, which has no transparency. */
function isOpaque(request: EncodeRequest, reduced: boolean): boolean {
  return OPAQUE_OUTPUTS.includes(request.format) || (request.format === FileFormat.TIFF && reduced);
}

function isReduced(request: EncodeRequest, context: ImageContext): boolean {
  return request.targetBytes !== undefined || request.quality < context.settings.qualityHigh;
}

async function encodeOnce(
  source: ImageSource,
  request: EncodeRequest,
  quality: number,
  lossless: boolean,
  context: ImageContext,
): Promise<Buffer> {
  const pipeline = openSharp(source.data, source.frames > 1, context);
  const reduced = isReduced(request, context);
  if (isOpaque(request, reduced)) {
    pipeline.flatten({ background: '#ffffff' });
  }
  if (request.format === FileFormat.BMP) {
    return bmp(pipeline, context);
  }
  withMetadata(pipeline, source, request);
  if (request.format === FileFormat.JPG) {
    pipeline.jpeg({ quality, mozjpeg: true });
  } else if (request.format === FileFormat.WEBP) {
    pipeline.webp({ quality, lossless });
  } else if (request.format === FileFormat.TIFF) {
    pipeline.tiff(reduced ? { quality, compression: 'jpeg' } : { compression: 'deflate' });
  } else if (request.format === FileFormat.GIF) {
    pipeline.gif(reduced ? gifOptions(quality) : {});
  } else {
    pipeline.png(reduced ? { palette: true, quality } : { compressionLevel: 9 });
  }
  return pipeline.toBuffer();
}

/** The best quality that fits under the target, found by a bounded binary search. */
export async function encodeToTarget(
  target: number,
  context: ImageContext,
  encodeAt: (quality: number) => Promise<Buffer>,
): Promise<Buffer> {
  if (!Number.isInteger(target) || target < 1) {
    throw overLimit('targetBytes', target);
  }
  let low = QUALITY_FLOOR;
  let high = QUALITY_CEILING;
  let best: Buffer | null = null;
  let smallest = Number.MAX_SAFE_INTEGER;
  for (let step = 0; step < context.settings.targetSearchSteps && low <= high; step += 1) {
    // The floor goes second: it says at once whether the target can be reached at all.
    const quality = step === 1 && best === null ? low : Math.ceil((low + high) / 2);
    ensureRunning(context.job.signal);
    const data = await encodeAt(quality);
    smallest = Math.min(smallest, data.length);
    if (data.length <= target) {
      best = data;
      low = quality + 1;
    } else {
      high = quality - 1;
    }
  }
  if (best === null) {
    throw new ImageFailure(FileErrorCode.TARGET_SIZE_UNREACHABLE, { limit: target, got: smallest });
  }
  return best;
}

/** Returns what the reopened file says about itself; null for a BMP, which only states its size. */
async function reopen(
  data: Buffer,
  source: ImageSource,
  format: FileFormat,
): Promise<Metadata | null> {
  if (format === FileFormat.BMP) {
    ensureVerified(data.readUInt32LE(2) === data.length, 'reopen');
    return null;
  }
  const meta = await sharp(data, { limitInputPixels: false, animated: true })
    .metadata()
    .catch(() => null);
  ensureVerified(meta !== null, 'reopen');
  const height = meta?.pageHeight ?? meta?.height;
  ensureVerified(meta?.width === source.width && height === source.height, 'dimensions');
  return meta;
}

export async function encodeImage(
  source: ImageSource,
  request: EncodeRequest,
  context: ImageContext,
): Promise<Encoded> {
  const { format, targetBytes, quality, keepMetadata } = request;
  if (format === FileFormat.WEBP) {
    ensureWithin('outputEdge', Math.max(source.width, source.height), WEBP_MAX_EDGE);
  }
  const reduced = isReduced(request, context);
  const lossless = source.frames > 1 && !reduced;
  const data =
    targetBytes === undefined
      ? await encodeOnce(source, request, quality, lossless, context)
      : await encodeToTarget(targetBytes, context, (at) =>
          encodeOnce(source, request, at, false, context),
        );
  const reopened = await reopen(data, source, format);
  const lossNotes: FileLossNote[] = [];
  if (source.hasAlpha && isOpaque(request, reduced)) {
    lossNotes.push(FileLossNote.TRANSPARENCY);
  }
  const lossy =
    format === FileFormat.JPG ||
    format === FileFormat.GIF ||
    (format === FileFormat.WEBP && !lossless);
  if (lossy || reduced) {
    lossNotes.push(FileLossNote.QUALITY);
  }
  // Asked to stay is not enough: a TIFF or GIF written here cannot hold camera data.
  if (source.metadata.some((kind) => !keepMetadata || !Object.hasOwn(reopened ?? {}, kind))) {
    lossNotes.push(FileLossNote.METADATA);
  }
  return { data, lossNotes };
}
