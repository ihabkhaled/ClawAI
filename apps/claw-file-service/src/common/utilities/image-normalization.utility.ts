import { HttpStatus, Logger } from '@nestjs/common';
import bmp from 'bmp-js';
import convertHeic from 'heic-convert';
import sharp from 'sharp';
import { BusinessException } from '../errors';
import { wholeFileMemoryBudget } from './whole-file-memory-budget.utility';
import {
  BMP_BYTES_PER_PIXEL_RGBA,
  BMP_HEADER_MIN_BYTES,
  BMP_HEIGHT_OFFSET,
  BMP_IMAGE_MIME_TYPES,
  BMP_MAX_PIXELS,
  BMP_WIDTH_OFFSET,
  EXIF_FIRST_TURNED_ORIENTATION,
  HEIC_JPEG_QUALITY,
  HEIF_IMAGE_MIME_TYPES,
  IMAGE_CONVERSION_TIMEOUT_CODE,
  IMAGE_TOO_LARGE_CODE,
  NORMALIZED_IMAGE_BACKGROUND,
  NORMALIZED_IMAGE_CODE,
  NORMALIZED_IMAGE_EXTENSION,
  NORMALIZED_IMAGE_MIME_TYPE,
  OPAQUE_ALPHA,
  SHARP_IMAGE_MIME_TYPES,
  SHARP_JPEG_QUALITY,
  SHARP_TIMEOUT_PREFIX,
} from '../../modules/files/constants/image-normalization.constants';
import {
  type ImageLimits,
  type ImageSize,
  type NormalizedImageUpload,
  type NormalizeImageInput,
  type PixelSize,
} from '../../modules/files/types/image-normalization.types';

const logger = new Logger('ImageNormalization');

// The only file that imports `heic-convert`, `sharp` and `bmp-js` (rules/13).

/** True when this MIME type is converted to JPEG at upload. */
export function isNormalizableImageMime(mimeType: string): boolean {
  return (
    HEIF_IMAGE_MIME_TYPES.has(mimeType) ||
    SHARP_IMAGE_MIME_TYPES.has(mimeType) ||
    BMP_IMAGE_MIME_TYPES.has(mimeType)
  );
}

/** `IMG_0001.HEIC` becomes `IMG_0001.jpg`; a name with no extension just gains one. */
export function withJpegExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return `${dot > 0 ? filename.slice(0, dot) : filename}${NORMALIZED_IMAGE_EXTENSION}`;
}

function decodeFailure(reason: string): BusinessException {
  return new BusinessException(
    `This image could not be read (${reason}). Re-export it as JPEG or PNG and upload it again.`,
    NORMALIZED_IMAGE_CODE,
    HttpStatus.UNPROCESSABLE_ENTITY,
  );
}

async function heifToJpeg(buffer: Buffer): Promise<Buffer> {
  const jpeg = await convertHeic({ buffer, format: 'JPEG', quality: HEIC_JPEG_QUALITY });
  return Buffer.from(jpeg);
}

async function sharpToJpeg(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer, { failOn: 'error' })
    .rotate()
    .flatten({ background: NORMALIZED_IMAGE_BACKGROUND })
    .jpeg({ quality: SHARP_JPEG_QUALITY })
    .toBuffer();
}

async function bmpToJpeg(buffer: Buffer): Promise<Buffer> {
  if (buffer.length < BMP_HEADER_MIN_BYTES) {
    throw decodeFailure('truncated BMP');
  }
  const width = buffer.readInt32LE(BMP_WIDTH_OFFSET);
  const height = Math.abs(buffer.readInt32LE(BMP_HEIGHT_OFFSET));
  if (width <= 0 || height <= 0 || width * height > BMP_MAX_PIXELS) {
    throw decodeFailure('BMP dimensions out of range');
  }
  const decoded = bmp.decode(buffer);
  // bmp-js hands back A-B-G-R per pixel with a zero alpha byte; sharp wants R-G-B-A.
  const pixels = decoded.width * decoded.height;
  const rgba = Buffer.alloc(pixels * BMP_BYTES_PER_PIXEL_RGBA);
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const at = pixel * BMP_BYTES_PER_PIXEL_RGBA;
    rgba.set(
      [
        decoded.data.readUInt8(at + 3),
        decoded.data.readUInt8(at + 2),
        decoded.data.readUInt8(at + 1),
        OPAQUE_ALPHA,
      ],
      at,
    );
  }
  return sharp(rgba, {
    raw: { width: decoded.width, height: decoded.height, channels: BMP_BYTES_PER_PIXEL_RGBA },
  })
    .jpeg({ quality: SHARP_JPEG_QUALITY })
    .toBuffer();
}

/**
 * Converts HEIC / HEIF / AVIF / TIFF / BMP to a JPEG, because no vision
 * provider reads them (Gemini takes HEIC but not AVIF or TIFF; OpenAI and
 * Anthropic take none of the five) and a browser cannot show most of them.
 * Any other image or file is returned untouched. A file that will not decode is
 * a 422 that says so, never a stored row no model can read.
 */
export async function normalizeImageUpload(
  input: NormalizeImageInput,
): Promise<NormalizedImageUpload> {
  const { mimeType, buffer } = input;
  if (!isNormalizableImageMime(mimeType)) {
    return { filename: input.filename, mimeType, buffer, converted: false };
  }
  try {
    let jpeg: Buffer;
    if (HEIF_IMAGE_MIME_TYPES.has(mimeType)) {
      jpeg = await heifToJpeg(buffer);
    } else if (BMP_IMAGE_MIME_TYPES.has(mimeType)) {
      jpeg = await bmpToJpeg(buffer);
    } else {
      jpeg = await sharpToJpeg(buffer);
    }
    logger.log(
      `normalizeImageUpload: ${mimeType} (${String(buffer.length)} bytes) -> ${NORMALIZED_IMAGE_MIME_TYPE} (${String(jpeg.length)} bytes)`,
    );
    return {
      filename: withJpegExtension(input.filename),
      mimeType: NORMALIZED_IMAGE_MIME_TYPE,
      buffer: jpeg,
      converted: true,
    };
  } catch (error: unknown) {
    if (error instanceof BusinessException) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : 'unknown decoder error';
    logger.warn(`normalizeImageUpload: ${mimeType} did not decode: ${reason}`);
    throw decodeFailure('the file is damaged or uses an unsupported variant');
  }
}

/**
 * A real format conversion of an already scanned image (ADR-315): the pixels are re-encoded, nothing
 * is redrawn. An animated source gives its first frame. The result is never wider, taller or larger
 * in pixels than the limits, the decode holds its place in the shared memory budget, and the
 * encoder is stopped at the time limit. Throws a typed 422 when it cannot be done, and the reason of
 * `limits.signal` when that aborts while the image waits for its place.
 */
export async function convertImage(
  buffer: Buffer,
  mimeType: string,
  target: 'png' | 'jpg' | 'webp',
  limits: ImageLimits,
  size?: ImageSize,
): Promise<Buffer> {
  try {
    const input = await decodableImage(buffer, mimeType, limits);
    const source = await uprightSize(input);
    const output = boundedSize(source, limits, size);
    const pixels = source.width * source.height + output.width * output.height;
    const convert = (): Promise<Buffer> => {
      const image = sharp(input, { failOn: 'error' })
        .timeout({ seconds: limits.timeoutSeconds })
        .rotate();
      if (size !== undefined) {
        image.resize({ ...output, fit: 'fill' });
      }
      return encodeImage(image, target);
    };
    return await wholeFileMemoryBudget.run(
      pixels * BMP_BYTES_PER_PIXEL_RGBA,
      convert,
      limits.signal,
    );
  } catch (error: unknown) {
    if (error instanceof BusinessException || limits.signal?.aborted === true) {
      throw error;
    }
    const reason = error instanceof Error ? error.message : 'unknown';
    logger.warn(`convertImage: ${mimeType} -> ${target} failed: ${reason}`);
    if (reason.startsWith(SHARP_TIMEOUT_PREFIX)) {
      throw new BusinessException(
        'This image took too long to convert.',
        IMAGE_CONVERSION_TIMEOUT_CODE,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    throw decodeFailure('the file is damaged or uses an unsupported variant');
  }
}

/** HEIC and BMP are decoded first. Their size is unknown until then, so they take the largest place. */
async function decodableImage(
  buffer: Buffer,
  mimeType: string,
  limits: ImageLimits,
): Promise<Buffer> {
  const heif = HEIF_IMAGE_MIME_TYPES.has(mimeType);
  return !heif && !BMP_IMAGE_MIME_TYPES.has(mimeType)
    ? buffer
    : wholeFileMemoryBudget.run(
        limits.maxPixels * BMP_BYTES_PER_PIXEL_RGBA,
        () => (heif ? heifToJpeg(buffer) : bmpToJpeg(buffer)),
        limits.signal,
      );
}

function encodeImage(
  image: ReturnType<typeof sharp>,
  target: 'png' | 'jpg' | 'webp',
): Promise<Buffer> {
  if (target === 'png') {
    return image.png().toBuffer();
  }
  return target === 'webp'
    ? image.webp({ quality: SHARP_JPEG_QUALITY }).toBuffer()
    : image
        .flatten({ background: NORMALIZED_IMAGE_BACKGROUND })
        .jpeg({ quality: SHARP_JPEG_QUALITY })
        .toBuffer();
}

/** Width and height as a viewer shows them, after the camera's rotation flag. */
async function uprightSize(input: Buffer): Promise<PixelSize> {
  const meta = await sharp(input).metadata();
  const turned = (meta.orientation ?? 1) >= EXIF_FIRST_TURNED_ORIENTATION;
  const width = meta.width ?? 1;
  const height = meta.height ?? 1;
  return turned ? { width: height, height: width } : { width, height };
}

/**
 * The size of the output, in the source's shape. An asked size is cut down to the limits; a plain
 * conversion is never shrunk behind the user's back, so one over the limits is refused.
 */
function boundedSize(source: PixelSize, limits: ImageLimits, size?: ImageSize): PixelSize {
  const largest = Math.min(
    limits.maxSidePx / source.width,
    limits.maxSidePx / source.height,
    Math.sqrt(limits.maxPixels / (source.width * source.height)),
  );
  if (size === undefined) {
    if (largest < 1) {
      throw new BusinessException(
        'This image has more pixels than can be converted.',
        IMAGE_TOO_LARGE_CODE,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return source;
  }
  const asked = askedScale(source, size);
  const scale = Math.min(asked, largest);
  const whole = asked > largest ? Math.floor : Math.round;
  return {
    width: Math.max(1, whole(source.width * scale)),
    height: Math.max(1, whole(source.height * scale)),
  };
}

function askedScale(source: PixelSize, size: ImageSize): number {
  if (size.scalePercent !== undefined) {
    return size.scalePercent / 100;
  }
  return Math.min(
    size.width === undefined ? Number.POSITIVE_INFINITY : size.width / source.width,
    size.height === undefined ? Number.POSITIVE_INFINITY : size.height / source.height,
  );
}

export async function imageSize(buffer: Buffer): Promise<{ width: number; height: number }> {
  const { width, height } = await sharp(buffer).metadata();
  return { width: width ?? 0, height: height ?? 0 };
}
