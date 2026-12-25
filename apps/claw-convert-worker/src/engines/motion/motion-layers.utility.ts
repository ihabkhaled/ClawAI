import { MOTION_ICON_PATTERN } from '@claw/shared-convert';
import { FileErrorCode } from '@claw/shared-types';
import sharp, { type OverlayOptions } from 'sharp';

import { overLimit, refuse } from '../video/utilities/video-refusal.utility';
import {
  EMOJI_FONT,
  LAYER_SVG_MAX_BYTES,
  PICTURE_FORMATS,
  PNG_LEVEL,
  SVG_DENSITY,
  SVG_DENSITY_MAX,
  UNSAFE_SVG,
} from './motion.constants';
import type {
  LayerBox,
  MotionAssets,
  MotionContext,
  PictureSlot,
  Size,
  StackItem,
} from './motion.types';

function failed(check: string): never {
  return refuse(FileErrorCode.CONVERSION_FAILED, { check });
}

/** The even number at or below a size: yuv420p cannot hold an odd width or height, and a mask must match its picture. */
function evenDown(value: number): number {
  return Math.floor(value / 2) * 2;
}

/** Whole pixels, even sizes, inside the frame: sharp refuses a layer that sticks out. */
export function checkedBox(box: LayerBox, size: Size): LayerBox {
  const rounded = {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: evenDown(Math.round(box.width)),
    height: evenDown(Math.round(box.height)),
  };
  const inside =
    Object.values(rounded).every(Number.isFinite) &&
    rounded.x >= 0 &&
    rounded.y >= 0 &&
    rounded.width > 0 &&
    rounded.height > 0 &&
    rounded.x + rounded.width <= size.width &&
    rounded.y + rounded.height <= size.height;
  return inside ? rounded : failed('layerBox');
}

function checkedSvg(svg: string): Buffer {
  if (Buffer.byteLength(svg) > LAYER_SVG_MAX_BYTES) {
    overLimit('layerBytes', Buffer.byteLength(svg), LAYER_SVG_MAX_BYTES);
  }
  if (UNSAFE_SVG.test(svg)) {
    refuse(FileErrorCode.REFUSED_UNSAFE, { check: 'layer' });
  }
  return Buffer.from(svg);
}

/** A full-frame drawing as a PNG of the frame size, shaped like a browser would shape it. */
async function drawSvg(svg: string, size: Size, maxPixels: number): Promise<Buffer> {
  const source = checkedSvg(svg);
  const own = await sharp(source, { limitInputPixels: maxPixels }).metadata();
  const density = Math.min(SVG_DENSITY_MAX, (SVG_DENSITY * size.width) / Math.max(1, own.width));
  return sharp(source, { density: Math.max(1, density), limitInputPixels: maxPixels })
    .resize(size.width, size.height, { fit: 'fill' })
    .ensureAlpha()
    .png({ compressionLevel: PNG_LEVEL })
    .toBuffer();
}

function pictureAsset(assets: MotionAssets, slot: PictureSlot): string {
  const asset = assets.get(slot.assetId);
  return asset === undefined || !PICTURE_FORMATS.has(asset.format)
    ? refuse(FileErrorCode.SOURCE_MISSING, { check: 'picture' })
    : asset.path;
}

/** A white rounded rectangle on black: the mask of a picture's corners. */
export function cornerMask(box: LayerBox, radius: number): Promise<Buffer> {
  const rx = Math.min(
    Math.max(0, Math.round(radius)),
    Math.floor(Math.min(box.width, box.height) / 2),
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(box.width)}" height="${String(box.height)}"><rect width="${String(box.width)}" height="${String(box.height)}" rx="${String(rx)}" fill="#fff"/></svg>`;
  return sharp(Buffer.from(svg))
    .flatten({ background: '#000000' })
    .greyscale()
    .png({ compressionLevel: PNG_LEVEL })
    .toBuffer();
}

/** The user's picture fitted to its box; corners are cut out here unless the mask is applied by ffmpeg. */
export async function pictureFile(
  context: MotionContext,
  slot: PictureSlot,
  box: LayerBox,
  roundCorners: boolean,
): Promise<Buffer> {
  const fitted = sharp(pictureAsset(context.assets, slot), {
    limitInputPixels: context.job.limits.maxPixels,
    failOn: 'error',
  })
    .rotate()
    .resize(box.width, box.height, {
      fit: slot.fit === 'cover' ? 'cover' : 'contain',
      background: '#00000000',
    })
    .ensureAlpha();
  const cut =
    roundCorners && slot.cornerRadius > 0
      ? fitted.composite([{ input: await cornerMask(box, slot.cornerRadius), blend: 'dest-in' }])
      : fitted;
  return cut.png({ compressionLevel: PNG_LEVEL }).toBuffer();
}

/** A small drawing of our own at its own size, as a PNG. */
export async function artPng(svg: string, maxPixels: number): Promise<Buffer> {
  return sharp(checkedSvg(svg), { limitInputPixels: maxPixels })
    .ensureAlpha()
    .png({ compressionLevel: PNG_LEVEL })
    .toBuffer();
}

/**
 * One emoji in colour at the size of its box. The SVG reader draws emoji as black shapes, so it is set as text
 * with the colour font; the text is checked to be one emoji, because the text renderer reads markup.
 */
export async function glyphPng(glyph: string, box: LayerBox, maxPixels: number): Promise<Buffer> {
  if (!MOTION_ICON_PATTERN.test(glyph)) {
    return refuse(FileErrorCode.REFUSED_UNSAFE, { check: 'glyph' });
  }
  const set = await sharp({
    text: {
      text: glyph,
      font: EMOJI_FONT,
      rgba: true,
      width: box.width,
      height: box.height,
    },
  })
    .png({ compressionLevel: PNG_LEVEL })
    .toBuffer();
  return sharp(set, { limitInputPixels: maxPixels })
    .resize(box.width, box.height, { fit: 'contain', background: '#00000000' })
    .png({ compressionLevel: PNG_LEVEL })
    .toBuffer();
}

/** The items laid on one frame, first at the back, as one PNG; `clear` leaves the ground transparent. */
export async function composeStack(
  context: MotionContext,
  items: readonly StackItem[],
  ground: 'black' | 'clear',
): Promise<Buffer> {
  const { size, settings, job } = context;
  if (items.length > settings.maxLayersPerScene) {
    overLimit('layers', items.length, settings.maxLayersPerScene);
  }
  const laid: OverlayOptions[] = [];
  for (const item of items) {
    if (item.kind === 'png') {
      laid.push({ input: item.data, left: 0, top: 0 });
    } else if (item.kind === 'svg') {
      laid.push({
        input: await drawSvg(item.layer.svg, size, job.limits.maxPixels),
        left: 0,
        top: 0,
      });
    } else {
      const box = checkedBox(item.slot.box, size);
      laid.push({
        input: await pictureFile(context, item.slot, box, true),
        left: box.x,
        top: box.y,
      });
    }
  }
  return sharp({
    create: {
      width: size.width,
      height: size.height,
      channels: 4,
      background: ground === 'black' ? '#000000' : '#00000000',
    },
  })
    .composite(laid)
    .png({ compressionLevel: PNG_LEVEL })
    .toBuffer();
}
