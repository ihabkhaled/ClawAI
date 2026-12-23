import sharp from 'sharp';

import { DRAWN_FONT, DRAWN_PIXELS_PER_POINT, POINTS_PER_INCH, RTL_LETTER } from './pdf.constants';
import type { DrawnWords } from './pdf.types';

/** Text for Pango: its markup characters are the user's own characters, never markup. */
function escapeMarkup(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** The first letter decides, as it does on screen. */
export function isRightToLeft(text: string): boolean {
  return RTL_LETTER.test(/\p{L}/u.exec(text)?.[0] ?? '');
}

/**
 * Words of any script as a picture on nothing: shaped, joined and in reading order. The standard PDF
 * fonts draw Latin letters only. `wrapAt` is a width in points.
 */
export async function drawWords(text: string, size: number, wrapAt?: number): Promise<DrawnWords> {
  const { data, info } = await sharp({
    text: {
      text: escapeMarkup(text),
      font: `${DRAWN_FONT} ${String(size)}`,
      dpi: POINTS_PER_INCH * DRAWN_PIXELS_PER_POINT,
      rgba: true,
      ...(wrapAt !== undefined && {
        width: Math.max(1, Math.floor(wrapAt * DRAWN_PIXELS_PER_POINT)),
        wrap: 'word-char' as const,
      }),
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return {
    png: data,
    width: info.width / DRAWN_PIXELS_PER_POINT,
    height: info.height / DRAWN_PIXELS_PER_POINT,
  };
}
