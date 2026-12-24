import { stat } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode, FileFormat, type FileJobInput } from '@claw/shared-types';
import { fileTypeFromFile } from 'file-type';
import sharp from 'sharp';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { PAGE_JPEG_QUALITY, UPSCALE_BELOW_PX } from './ocr.constants';
import { OcrRefusal } from './ocr.error';
import { runOcrTool } from './ocr-tool.utility';
import type { OcrContext } from './ocr.types';

function corrupt(): OcrRefusal {
  return new OcrRefusal(FileErrorCode.SOURCE_CORRUPT);
}

async function heicToPng(context: OcrContext, file: string, name: string): Promise<string> {
  const target = path.join(context.job.scratchDir, `${name}.png`);
  const result = await runOcrTool(context, ExternalTool.HEIF_CONVERT, [file, target]);
  if (result.status !== ToolStatus.OK || (await stat(target).catch(() => null)) === null) {
    throw corrupt();
  }
  return target;
}

/**
 * Header only: nothing is decoded before the pixel count was checked. The first bytes must be those of a
 * picture, so a drawing named `.png` never reaches the SVG reader inside sharp.
 */
async function readHeader(file: string): Promise<{ pixels: number; pages: number }> {
  try {
    const type = await fileTypeFromFile(file);
    if (type?.mime.startsWith('image/') !== true) {
      throw corrupt();
    }
    const meta = await sharp(file, { limitInputPixels: false }).metadata();
    return { pixels: meta.width * (meta.pageHeight ?? meta.height), pages: meta.pages ?? 1 };
  } catch {
    throw corrupt();
  }
}

/** Page count of an image input. Only TIFF has pages; an animation is refused, never cut. */
export async function imagePages(
  context: OcrContext,
  input: FileJobInput,
  index: number,
): Promise<{ file: string; pages: number }> {
  const file =
    input.format === FileFormat.HEIC
      ? await heicToPng(context, input.path, `heic-${String(index)}`)
      : input.path;
  const { maxPixels } = context.job.limits;
  const { pixels, pages } = await readHeader(file);
  if (pixels > maxPixels) {
    const errorParams = { limit: 'pixels', max: maxPixels, got: pixels };
    throw new OcrRefusal(FileErrorCode.LIMIT_EXCEEDED, errorParams);
  }
  if (pages > 1 && input.format !== FileFormat.TIFF) {
    throw new OcrRefusal(FileErrorCode.UNSUPPORTED_SOURCE, { reason: 'animated_image' });
  }
  return { file, pages };
}

/**
 * One upright, flat, opaque picture of a page. JPEG for a searchable PDF (tesseract embeds it as it
 * is), PNG otherwise. EXIF and every other metadata are dropped.
 */
export async function preparePage(
  context: OcrContext,
  file: string,
  page: number,
  target: string,
): Promise<string> {
  const { maxPixels } = context.job.limits;
  try {
    const upright = await sharp(file, {
      limitInputPixels: maxPixels,
      page,
      pages: 1,
      failOn: 'error',
    })
      .autoOrient()
      .flatten({ background: '#ffffff' })
      .toColourspace('srgb')
      .png()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = upright.info;
    const doubled = width < UPSCALE_BELOW_PX && width * height * 4 <= maxPixels;
    const image = doubled ? sharp(upright.data).resize({ width: width * 2 }) : sharp(upright.data);
    const encoded = target.endsWith('.jpg')
      ? image.jpeg({ quality: PAGE_JPEG_QUALITY })
      : image.png();
    await encoded.toFile(target);
    return target;
  } catch {
    throw corrupt();
  }
}

export async function rotatePage(file: string, degrees: number): Promise<void> {
  const rotated = sharp(file).rotate(degrees, { background: '#ffffff' });
  const buffer = await (
    file.endsWith('.jpg') ? rotated.jpeg({ quality: PAGE_JPEG_QUALITY }) : rotated.png()
  ).toBuffer();
  await sharp(buffer).toFile(file);
}
