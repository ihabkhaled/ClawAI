import sharp from 'sharp';

import { CAPTION, FONT_FAMILY, PNG_LEVEL, RIGHT_TO_LEFT } from './motion.constants';
import type { CaptionLayout, CaptionLook, Size } from './motion.types';

const ESCAPES: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&apos;'],
]);

export function escapeXml(text: string): string {
  return [...text]
    .filter((char) => (char.codePointAt(0) ?? 0) >= 32)
    .map((char) => ESCAPES.get(char) ?? char)
    .join('');
}

function chunks(word: string, size: number): string[] {
  const letters = [...word];
  return Array.from({ length: Math.ceil(letters.length / size) }, (_, index) =>
    letters.slice(index * size, (index + 1) * size).join(''),
  );
}

/** Greedy lines of at most `perLine` letters; a word longer than a line (Chinese, Japanese) is cut by letter. */
export function wrapLines(text: string, perLine: number): string[] {
  const pieces = text
    .split(/\s+/u)
    .filter((part) => part !== '')
    .flatMap((word) => ([...word].length > perLine ? chunks(word, perLine) : [word]));
  const lines: string[] = [];
  let line = '';
  for (const piece of pieces) {
    const joined = line === '' ? piece : `${line} ${piece}`;
    if ([...joined].length > perLine && line !== '') {
      lines.push(line);
      line = piece;
    } else {
      line = joined;
    }
  }
  return line === '' ? lines : [...lines, line];
}

function fit(text: string, size: Size): { lines: string[]; fontSize: number } {
  const last = CAPTION.sizes.length - 1;
  for (const [index, ratio] of CAPTION.sizes.entries()) {
    // The short side, like the height of "720p": a tall picture has narrow lines, not bigger letters.
    const fontSize = Math.round(Math.min(size.width, size.height) * ratio);
    const perLine = Math.max(
      4,
      Math.floor((size.width * CAPTION.width) / (fontSize * CAPTION.glyph)),
    );
    const lines = wrapLines(text, perLine);
    if (lines.length <= CAPTION.lines || index === last) {
      const shown = lines.slice(0, CAPTION.lines);
      const cut = lines.length > CAPTION.lines;
      return { lines: cut ? [...shown.slice(0, -1), `${shown.at(-1) ?? ''}…`] : shown, fontSize };
    }
  }
  return { lines: [], fontSize: 0 };
}

function band(
  look: CaptionLook,
  size: Size,
  lines: readonly string[],
  fontSize: number,
  leading: number,
  lastBaseline: number,
): string {
  if (look.opacity <= 0) {
    return '';
  }
  const pad = Math.round(fontSize * CAPTION.padding);
  const longest = Math.max(...lines.map((line) => [...line].length));
  const width = Math.min(size.width, Math.round(longest * fontSize * CAPTION.glyph) + pad * 2);
  const height = lines.length * leading + pad;
  const x = Math.round((size.width - width) / 2);
  const y = lastBaseline - (lines.length - 1) * leading - fontSize - Math.round(pad / 2);
  const radius = Math.round(look.radius * size.height);
  return `<rect x="${String(x)}" y="${String(y)}" width="${String(width)}" height="${String(height)}" rx="${String(radius)}" fill="${escapeXml(look.background)}" fill-opacity="${String(look.opacity)}"/>`;
}

function layoutOf(text: string, size: Size, look: CaptionLook): CaptionLayout {
  const { lines, fontSize } = fit(text, size);
  return {
    lines,
    fontSize,
    leading: Math.round(fontSize * CAPTION.leading),
    lastBaseline: Math.round(size.height * (1 - look.bottom)),
    pad: Math.round(fontSize * CAPTION.padding),
  };
}

/** Pixels from the bottom edge up to the top of the caption, so the scene can keep its content above it. */
export function captionReserve(text: string, size: Size, look: CaptionLook): number {
  const { lines, fontSize, leading, lastBaseline, pad } = layoutOf(text, size, look);
  if (lines.length === 0) {
    return 0;
  }
  const top = lastBaseline - (lines.length - 1) * leading - fontSize - Math.round(pad / 2);
  return Math.max(0, Math.ceil(size.height - top + fontSize * CAPTION.gap));
}

/** The words of a scene as a transparent full-frame PNG: a band in the style's colours, the text low in the picture. */
export async function captionPng(text: string, size: Size, look: CaptionLook): Promise<Buffer> {
  const { lines, fontSize, leading, lastBaseline } = layoutOf(text, size, look);
  if (lines.length === 0) {
    return sharp({
      create: { width: size.width, height: size.height, channels: 4, background: '#00000000' },
    })
      .png({ compressionLevel: PNG_LEVEL })
      .toBuffer();
  }
  const rows = lines.map((line, index) => {
    const y = lastBaseline - (lines.length - 1 - index) * leading;
    return `<text x="${String(Math.round(size.width / 2))}" y="${String(y)}">${escapeXml(line)}</text>`;
  });
  const direction = RIGHT_TO_LEFT.test(text) ? 'rtl' : 'ltr';
  const outline =
    look.opacity > 0
      ? ''
      : ` stroke="#000000" stroke-width="${String(Math.round(fontSize * CAPTION.stroke))}" paint-order="stroke" stroke-linejoin="round"`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size.width)}" height="${String(size.height)}">`,
    band(look, size, lines, fontSize, leading, lastBaseline),
    `<g font-family="${FONT_FAMILY}" font-size="${String(fontSize)}" text-anchor="middle" direction="${direction}" fill="${escapeXml(look.text)}"${outline}>`,
    `${rows.join('')}</g></svg>`,
  ].join('');
  return sharp(Buffer.from(svg)).ensureAlpha().png({ compressionLevel: PNG_LEVEL }).toBuffer();
}
