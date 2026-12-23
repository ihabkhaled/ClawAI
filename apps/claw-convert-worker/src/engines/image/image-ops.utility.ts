import { FileErrorCode, FileOpType, FileResizeFit } from '@claw/shared-types';
import sharp, { type Sharp } from 'sharp';

import type { FrameSize, ImageContext, ImageSource, PictureOp } from './image.types';
import { ImageFailure } from './image-failure';
import { ensureRunning, ensureWithin, overLimit } from './image-guard.utility';
import { ensureSize } from './image-load.utility';
import { watermarkLayer } from './watermark.utility';

function unsupported(op: string): ImageFailure {
  return new ImageFailure(FileErrorCode.UNSUPPORTED_FORMAT, { op });
}

function wholeAtLeast(value: number, min: number, name: string): number {
  if (!Number.isInteger(value) || value < min) {
    throw overLimit(name, value);
  }
  return value;
}

/** The size a resize produces, computed before sharp is asked to allocate it. */
export function resizedSize(
  source: FrameSize,
  op: Extract<PictureOp, { type: 'resize' }>,
): FrameSize {
  const width = op.width === undefined ? undefined : wholeAtLeast(op.width, 1, 'width');
  const height = op.height === undefined ? undefined : wholeAtLeast(op.height, 1, 'height');
  if (width === undefined && height === undefined) {
    throw unsupported(op.type);
  }
  const scaled = (scale: number): FrameSize => ({
    ...source,
    width: Math.max(1, Math.round(source.width * scale)),
    height: Math.max(1, Math.round(source.height * scale)),
  });
  if (width === undefined) {
    return scaled((height ?? 1) / source.height);
  }
  if (height === undefined) {
    return scaled(width / source.width);
  }
  return op.fit === FileResizeFit.COVER || op.fit === FileResizeFit.STRETCH
    ? { ...source, width, height }
    : scaled(Math.min(width / source.width, height / source.height));
}

function resize(
  pipeline: Sharp,
  source: ImageSource,
  op: Extract<PictureOp, { type: 'resize' }>,
  context: ImageContext,
): FrameSize {
  const size = resizedSize(source, op);
  const factor = Math.max(size.width / source.width, size.height / source.height);
  ensureWithin('upscaleFactor', Math.ceil(factor), context.settings.maxUpscaleFactor);
  ensureWithin('outputEdge', Math.max(size.width, size.height), context.settings.maxOutputEdgePx);
  ensureSize(size, context);
  pipeline.resize({
    width: size.width,
    height: size.height,
    // The size is already worked out, so only cover needs more than "fill the box".
    fit: op.fit === FileResizeFit.COVER ? 'cover' : 'fill',
  });
  return size;
}

function crop(
  pipeline: Sharp,
  source: ImageSource,
  op: Extract<PictureOp, { type: 'crop' }>,
): FrameSize {
  const left = wholeAtLeast(op.x, 0, 'cropX');
  const top = wholeAtLeast(op.y, 0, 'cropY');
  const width = wholeAtLeast(op.width, 1, 'cropWidth');
  const height = wholeAtLeast(op.height, 1, 'cropHeight');
  ensureWithin('cropRight', left + width, source.width);
  ensureWithin('cropBottom', top + height, source.height);
  pipeline.extract({ left, top, width, height });
  return { width, height, frames: source.frames };
}

function rotate(
  pipeline: Sharp,
  source: ImageSource,
  op: Extract<PictureOp, { type: 'rotate' }>,
): FrameSize {
  if (![90, 180, 270].includes(op.degrees) || op.ranges !== undefined) {
    throw unsupported(op.type);
  }
  if (source.frames === 1) {
    pipeline.rotate(op.degrees);
  }
  return op.degrees === 180
    ? source
    : { width: source.height, height: source.width, frames: source.frames };
}

export function openSharp(data: Buffer, animated: boolean, context: ImageContext): Sharp {
  return sharp(data, {
    animated,
    failOn: 'error',
    limitInputPixels: Math.max(context.limits.maxPixels, context.settings.maxTotalPixels),
  });
}

/** One page of a multi-page picture. */
export function openPage(data: Buffer, page: number, context: ImageContext): Sharp {
  return sharp(data, { page, failOn: 'error', limitInputPixels: context.limits.maxPixels });
}

/** libvips turns the whole strip of frames, which tears an animation apart: one frame at a time. */
async function turnFrames(
  source: ImageSource,
  degrees: number,
  context: ImageContext,
): Promise<Buffer> {
  const { pages = 1, delay, loop } = await openSharp(source.data, true, context).metadata();
  const frames: Buffer[] = [];
  for (let page = 0; page < pages; page += 1) {
    ensureRunning(context.job.signal);
    const frame = openPage(source.data, page, context).rotate(degrees);
    frames.push(await frame.png({ compressionLevel: 1 }).toBuffer());
  }
  return sharp(frames, { join: { animated: true } })
    .webp({
      lossless: true,
      effort: 1,
      ...(delay && { delay }),
      ...(loop !== undefined && { loop }),
    })
    .toBuffer();
}

/** Keeps everything the next step or the encoder may need; a CMYK profile would not fit RGB pixels. */
function carryMetadata(pipeline: Sharp, source: ImageSource, context: ImageContext): void {
  if (source.isTurned && source.metadata.includes('exif')) {
    const keep = context.job.ops.some((op) => op.type === FileOpType.METADATA && op.keep);
    if (keep) {
      // The only way to correct the stale tag; it also turns the pixels into sRGB.
      pipeline.withMetadata({ orientation: 1 });
    } else {
      pipeline.keepIccProfile().keepXmp();
    }
  } else if (source.isCmyk) {
    pipeline.keepExif().keepXmp();
  } else {
    pipeline.keepMetadata();
  }
}

/**
 * Applies the picture ops one after the other, each on the result of the last, keeping metadata so
 * the encoder alone decides what leaves. The first step also applies the EXIF orientation.
 */
export async function applyOps(
  source: ImageSource,
  ops: readonly PictureOp[],
  animated: boolean,
  context: ImageContext,
): Promise<ImageSource> {
  let current: ImageSource = animated ? source : { ...source, frames: 1 };
  for (const [index, op] of [null, ...ops].entries()) {
    const pipeline = openSharp(current.data, animated, context);
    if (index === 0 && !source.isTurned) {
      pipeline.autoOrient();
    }
    let size: FrameSize = current;
    if (op?.type === FileOpType.RESIZE) {
      size = resize(pipeline, current, op, context);
    } else if (op?.type === FileOpType.CROP) {
      size = crop(pipeline, current, op);
    } else if (op?.type === FileOpType.ROTATE) {
      size = rotate(pipeline, current, op);
    } else if (op?.type === FileOpType.WATERMARK) {
      // Laid once on every frame: the frames of an animation lie under each other.
      const input = await watermarkLayer(op.text, current, context);
      pipeline.composite([{ input, tile: true, left: 0, top: 0 }]);
      if (!source.hasAlpha) {
        // Laying a see-through layer over a picture adds an alpha channel that nothing uses.
        pipeline.removeAlpha();
      }
    }
    carryMetadata(pipeline, source, context);
    let data: Buffer;
    if (animated && op?.type === FileOpType.ROTATE) {
      data = await turnFrames(current, op.degrees, context);
    } else if (animated) {
      data = await pipeline.webp({ lossless: true, effort: 1 }).toBuffer();
    } else {
      data = await pipeline.png({ compressionLevel: 1 }).toBuffer();
    }
    current = { ...current, ...size, data };
  }
  return current;
}
