import { FileErrorCode, FileFormat, FileLossNote, FileResizeFit } from '@claw/shared-types';
import { fileTypeFromFile } from 'file-type';
import sharp, { type Sharp } from 'sharp';

import { MS_PER_SECOND } from '../../core/constants/process.constants';
import { scratchPath } from '../video/utilities/video-files.utility';
import { overLimit, refuse, VideoRefusal } from '../video/utilities/video-refusal.utility';
import {
  BACKGROUND,
  FIRST_TURNED_ORIENTATION,
  PICTURE_TYPES,
  SHARP_FIT,
} from './slideshow.constants';
import type {
  Canvas,
  Picture,
  PictureInfo,
  PreparedPictures,
  SlideshowContext,
  SlideshowInput,
} from './slideshow.types';
import { canvasFor } from './slideshow-plan.utility';

function open(context: SlideshowContext, filePath: string): Sharp {
  return sharp(filePath, {
    limitInputPixels: context.job.limits.maxPixels,
    failOn: 'error',
  }).timeout({ seconds: Math.ceil(context.job.limits.timeoutMs / MS_PER_SECOND) });
}

/** A decoder failure is a damaged picture; an expected refusal passes through. */
async function decoding<Value>(work: () => Promise<Value>): Promise<Value> {
  try {
    return await work();
  } catch (error: unknown) {
    if (error instanceof VideoRefusal) {
      throw error;
    }
    return refuse(FileErrorCode.SOURCE_CORRUPT);
  }
}

/** Reads the header only. The first bytes must match, so no other loader (SVG) is ever reached. */
async function inspectPicture(
  context: SlideshowContext,
  input: SlideshowInput,
): Promise<PictureInfo> {
  const detected = await fileTypeFromFile(input.path).catch(() => null);
  if (!detected || detected.ext !== PICTURE_TYPES.get(input.format)) {
    return refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  const header = await decoding(() => sharp(input.path, { limitInputPixels: false }).metadata());
  const { width, height } = header;
  const pixels = width * height;
  if (!(pixels > 0)) {
    return refuse(FileErrorCode.SOURCE_CORRUPT);
  }
  if (pixels > context.job.limits.maxPixels) {
    overLimit('pixels', pixels, context.job.limits.maxPixels);
  }
  const turned = (header.orientation ?? 1) >= FIRST_TURNED_ORIENTATION;
  const transparent =
    header.hasAlpha && !(await decoding(() => open(context, input.path).stats())).isOpaque;
  return {
    width: turned ? height : width,
    height: turned ? width : height,
    animated: (header.pages ?? 1) > 1,
    transparent,
  };
}

/** One upright, opaque frame of exactly the canvas size, without any of the file's metadata. */
async function drawFrame(
  context: SlideshowContext,
  picture: Picture,
  canvas: Canvas,
  target: string,
): Promise<void> {
  const fit = SHARP_FIT.get(context.plan.resize?.fit ?? FileResizeFit.CONTAIN) ?? 'contain';
  await decoding(() =>
    open(context, picture.path)
      .autoOrient()
      .flatten({ background: BACKGROUND })
      .resize(canvas.width, canvas.height, { fit, background: BACKGROUND })
      .toColourspace('srgb')
      .png({ compressionLevel: 1 })
      .toFile(target),
  );
}

function lossNotesOf(context: SlideshowContext, pictures: readonly Picture[]): FileLossNote[] {
  return [
    FileLossNote.QUALITY,
    ...(pictures.some((picture) => picture.animated) ? [FileLossNote.ANIMATION] : []),
    ...(pictures.some((picture) => picture.transparent) ? [FileLossNote.TRANSPARENCY] : []),
    // A video made from several pictures has nowhere to keep their location and device data.
    ...(context.plan.metadata?.keep === true ? [FileLossNote.METADATA] : []),
  ];
}

/** Checks every picture before drawing any, then writes the frames ffmpeg will read. */
export async function preparePictures(
  context: SlideshowContext,
  inputs: readonly SlideshowInput[],
): Promise<PreparedPictures> {
  const pictures: Picture[] = [];
  for (const input of inputs) {
    pictures.push({ ...(await inspectPicture(context, input)), path: input.path });
  }
  const first = pictures[0] ?? refuse(FileErrorCode.SOURCE_MISSING);
  const canvas = canvasFor(context, first);
  const frames: string[] = [];
  for (const [index, picture] of pictures.entries()) {
    if (context.job.signal.aborted) {
      refuse(FileErrorCode.TIMEOUT);
    }
    const target = scratchPath(context.job.scratchDir, `frame-${String(index)}`, FileFormat.PNG);
    await drawFrame(context, picture, canvas, target);
    frames.push(target);
  }
  return { frames, lossNotes: lossNotesOf(context, pictures) };
}
