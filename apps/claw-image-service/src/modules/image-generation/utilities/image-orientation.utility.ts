import { Logger } from '@nestjs/common';
import sharp from 'sharp';

import { ImageFailureCode } from '../../../common/enums';
import {
  EXIF_ORIENTATION_UPRIGHT,
  UPRIGHT_ENCODE_QUALITY,
  UPRIGHT_MAX_PIXELS,
} from '../constants/image-edit.constants';
import { type ImageReference } from '../types/image-generation.types';
import { imageEditRefusal } from './image-mask.utility';

const logger = new Logger('ImageOrientation');

// The only file in this service that imports `sharp` (rules/13).

/** The EXIF orientation of the bytes; upright when there is none or they are not a readable image. */
async function readExifOrientation(bytes: Buffer): Promise<number> {
  try {
    // Header only, so the pixel limit belongs to the decode below, not here.
    const { orientation } = await sharp(bytes, { limitInputPixels: false }).metadata();
    return orientation ?? EXIF_ORIENTATION_UPRIGHT;
  } catch {
    return EXIF_ORIENTATION_UPRIGHT;
  }
}

/**
 * The image with its EXIF orientation applied to the pixels and the tag gone.
 *
 * A phone photo is often stored sideways with a tag saying how to turn it. The
 * browser's mask editor draws on the turned picture, so the mask has the turned
 * size. Comparing it with the stored size refused a good mask, and sending the
 * stored pixels would put the painted area somewhere else. The size check and
 * the provider both get these upright bytes.
 *
 * Same format as the input. An image that is already upright (or cannot be
 * read, which the mask check then judges) comes back as the same object.
 */
export async function toUprightImage(image: ImageReference): Promise<ImageReference> {
  const bytes = Buffer.from(image.base64, 'base64');
  const orientation = await readExifOrientation(bytes);
  if (orientation <= EXIF_ORIENTATION_UPRIGHT) {
    return image;
  }
  try {
    const upright = await sharp(bytes, { limitInputPixels: UPRIGHT_MAX_PIXELS })
      .autoOrient()
      .jpeg({ quality: UPRIGHT_ENCODE_QUALITY, force: false })
      .webp({ quality: UPRIGHT_ENCODE_QUALITY, force: false })
      .toBuffer();
    logger.log(`toUprightImage: applied EXIF orientation=${String(orientation)}`);
    return { base64: upright.toString('base64'), mimeType: image.mimeType };
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : 'unknown error';
    logger.warn(`toUprightImage: orientation=${String(orientation)} not applied: ${detail}`);
    throw imageEditRefusal(ImageFailureCode.MASK_INVALID, 'the image could not be turned upright');
  }
}
