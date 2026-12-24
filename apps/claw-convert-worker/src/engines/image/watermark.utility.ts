import { FileErrorCode, FileOpType } from '@claw/shared-types';
import sharp from 'sharp';

import { drawWords } from '../pdf/pdf-words.utility';
import { TRANSPARENT, WATERMARK_EDGE, WATERMARK_SHARE } from './image.constants';
import type { FrameSize, ImageContext } from './image.types';
import { ImageFailure } from './image-failure';
import { ensureWithin } from './image-guard.utility';

/** The user's words, white with a dark edge, pale along the diagonal of an empty frame. */
export async function watermarkLayer(
  text: string,
  frame: FrameSize,
  context: ImageContext,
): Promise<Buffer> {
  const { watermarkMaxChars, watermarkOpacityPercent } = context.settings;
  const words = text.replaceAll(/[\s\p{C}]+/gu, ' ').trim();
  const { length } = [...words];
  if (length === 0) {
    throw new ImageFailure(FileErrorCode.UNSUPPORTED_FORMAT, { op: FileOpType.WATERMARK });
  }
  ensureWithin('characters', length, watermarkMaxChars);
  const drawn = await drawWords(words, 48);
  const diagonal = Math.hypot(frame.width, frame.height);
  const scale = Math.min(
    (diagonal * WATERMARK_SHARE.LENGTH) / drawn.width,
    (frame.height * WATERMARK_SHARE.HEIGHT) / drawn.height,
  );
  const width = Math.max(1, Math.round(drawn.width * scale));
  const height = Math.max(1, Math.round(drawn.height * scale));
  const dark = await sharp(drawn.png).resize({ width, height, fit: 'fill' }).png().toBuffer();
  const white = await sharp(dark).negate({ alpha: false }).png().toBuffer();
  const edge = Math.max(1, Math.round(height * WATERMARK_EDGE));
  const both = await sharp({
    create: { width: width + edge, height: height + edge, channels: 4, background: TRANSPARENT },
  })
    .composite([
      { input: dark, left: edge, top: edge },
      { input: white, left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
  const angle = -(Math.atan2(frame.height, frame.width) * 180) / Math.PI;
  const tilted = await sharp(both).rotate(angle, { background: TRANSPARENT }).png().toBuffer();
  const fitted = await sharp(tilted)
    .resize({ width: frame.width, height: frame.height, fit: 'inside', withoutEnlargement: true })
    .linear([1, 1, 1, watermarkOpacityPercent / 100], [0, 0, 0, 0])
    .png()
    .toBuffer();
  return sharp({
    create: { width: frame.width, height: frame.height, channels: 4, background: TRANSPARENT },
  })
    .composite([{ input: fitted, gravity: 'centre' }])
    .png({ compressionLevel: 1 })
    .toBuffer();
}
