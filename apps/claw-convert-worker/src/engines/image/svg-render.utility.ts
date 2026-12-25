import { FileErrorCode, FileOpType, FileResizeFit } from '@claw/shared-types';
import { Resvg } from '@resvg/resvg-js';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import sharp from 'sharp';

import { SHAPED_LETTER, SVG_DENSITY, SVG_DENSITY_RANGE, SVG_FONT } from './image.constants';
import type { ImageContext, PictureOp, Size } from './image.types';
import { decodeFailure, ImageFailure } from './image-failure';
import { ensureVerified, ensureWithin } from './image-guard.utility';
import { resizedSize } from './image-ops.utility';

/** The size the drawing gives itself, which may have a fraction. */
function probe(svg: string): Size {
  let parsed: Resvg;
  try {
    parsed = new Resvg(svg, { font: { loadSystemFonts: false } });
  } catch {
    throw new ImageFailure(FileErrorCode.SOURCE_CORRUPT);
  }
  ensureVerified(parsed.imagesToResolve().length === 0, 'references');
  return { width: parsed.width, height: parsed.height };
}

/**
 * resvg shapes a line with one font at a time and draws boxes, or letters over each other, once
 * Arabic, Hindi or the like share a line with another script. The SVG reader inside sharp shapes
 * them as a browser does. It only ever gets a drawing that safeSvg accepted and wrote out again.
 */
async function drawShaped(svg: string, own: Size, size: Size): Promise<Buffer> {
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = document.documentElement;
  if (root === null) {
    throw new ImageFailure(FileErrorCode.SOURCE_CORRUPT);
  }
  // Plain pixels, so both renderers agree on the size whatever the units or missing sides were.
  root.setAttribute('width', String(own.width));
  root.setAttribute('height', String(own.height));
  const { MIN, MAX } = SVG_DENSITY_RANGE;
  return sharp(Buffer.from(new XMLSerializer().serializeToString(document)), {
    density: Math.min(MAX, Math.max(MIN, (SVG_DENSITY * size.width) / own.width)),
    limitInputPixels: false,
  })
    .resize({ ...size, fit: 'fill' })
    .ensureAlpha()
    .png()
    .toBuffer()
    .catch((error: unknown) => {
      throw decodeFailure(error);
    });
}

/**
 * Renders an already-checked SVG. A leading resize sets the render size, so the drawing is
 * rasterised sharp at that size; the caller then drops that op.
 */
export async function renderSvg(
  svg: string,
  first: PictureOp | undefined,
  context: ImageContext,
): Promise<{ data: Buffer; consumed: boolean }> {
  const own = probe(svg);
  const intrinsic = { width: Math.ceil(own.width), height: Math.ceil(own.height) };
  const resize =
    first?.type === FileOpType.RESIZE &&
    (first.fit ?? FileResizeFit.CONTAIN) === FileResizeFit.CONTAIN;
  const { width, height } = resize ? resizedSize({ ...intrinsic, frames: 1 }, first) : intrinsic;
  ensureWithin('outputEdge', Math.max(width, height), context.settings.maxOutputEdgePx);
  ensureWithin('pixels', width * height, context.limits.maxPixels);
  const data = SHAPED_LETTER.test(svg)
    ? await drawShaped(svg, own, { width, height })
    : new Resvg(svg, {
        font: { loadSystemFonts: true, defaultFontFamily: SVG_FONT },
        fitTo: { mode: 'width', value: width },
      })
        .render()
        .asPng();
  // Nothing drawn at all means an empty or unreadable drawing, never a success.
  const { channels } = await sharp(data, { limitInputPixels: context.limits.maxPixels }).stats();
  ensureVerified((channels[3]?.max ?? 0) > 0, 'blank');
  return { data, consumed: resize };
}
