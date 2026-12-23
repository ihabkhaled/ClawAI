import { createRequire } from 'node:module';
import path from 'node:path';

import { OutputOrigin } from '../output-origin.enum';
import { VerifyCheck } from '../verify-check.enum';
import { failed, overLimit, VerifyFailure } from '../verify-failure.error';
import type { StructureVerifier } from '../verify.types';
import { pdfReader } from './pdf-engine';

const HEADER = '%PDF-';
const TRAILER = '%%EOF';
const TRAILER_WINDOW = 1024; // invariant(wire): readers look for %%EOF in the last kilobyte
const PAINT_OPS: ReadonlySet<string> = new Set([
  'constructPath',
  'fill',
  'stroke',
  'shadingFill',
  'paintImageXObject',
  'paintInlineImageXObject',
  'paintImageMaskXObject',
  'paintFormXObjectBegin',
]);

const TEXT_OPS: ReadonlySet<string> = new Set([
  'showText',
  'showSpacedText',
  'nextLineShowText',
  'nextLineSetSpacingShowText',
]);

/** The CMaps shipped with pdf.js: without them, text in a CJK font that is not embedded is lost. */
function cMapFolder(): string {
  const entry = createRequire(import.meta.url).resolve('pdfjs-dist/package.json');
  return `${path.dirname(entry)}/cmaps/`;
}

/** The operators of `names`, as pdf.js numbers them. */
function operators(ops: Record<string, number>, names: ReadonlySet<string>): ReadonlySet<number> {
  return new Set(Object.entries(ops).flatMap(([name, code]) => (names.has(name) ? [code] : [])));
}

/** Glyphs painted by one text operator, blanks and spacing numbers aside. */
function paintsGlyphs(args: unknown): boolean {
  return [args].flat(Number.POSITIVE_INFINITY).some((glyph) => {
    const shown = typeof glyph === 'object' && glyph !== null && 'unicode' in glyph;
    return shown && !/^\s+$/u.test(String(glyph.unicode));
  });
}

/** Our renderer numbers every page; a page holding only its number holds nothing we wrote. */
function withoutPageNumber(text: string, page: number): string {
  const lines = text.split('\n');
  return lines.at(-1)?.trim() === String(page) ? lines.slice(0, -1).join('\n').trim() : text;
}

/** Opened with pdf.js 6, which evaluates no code (no network, no system fonts); every page is read. */
export const verifyPdf: StructureVerifier = async (bytes, { expected, limits, signal }) => {
  if (bytes.toString('latin1', 0, HEADER.length) !== HEADER) {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
  // pdf.js rebuilds a cut-off file and would call it fine.
  if (!bytes.subarray(-TRAILER_WINDOW).includes(TRAILER)) {
    throw failed(VerifyCheck.CORRUPT);
  }
  const { getDocument, OPS, VerbosityLevel } = await pdfReader();
  const task = getDocument({
    // pdf.js takes ownership of the array it is given.
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: true,
    cMapUrl: cMapFolder(),
    cMapPacked: true,
    verbosity: VerbosityLevel.ERRORS,
  });
  const stop = (): void => void task.destroy();
  signal.addEventListener('abort', stop, { once: true });
  try {
    const document = await task.promise;
    if (document.numPages > limits.maxPages) {
      throw overLimit(limits.maxPages, document.numPages);
    }
    const paint = operators(OPS, PAINT_OPS);
    const show = operators(OPS, TEXT_OPS);
    const texts: string[] = [];
    let hasVisual = false;
    for (let number = 1; number <= document.numPages; number += 1) {
      signal.throwIfAborted();
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const raw = content.items
        .map((item) => ('str' in item ? `${item.str}${item.hasEOL ? '\n' : ''}` : ''))
        .join('')
        .trim();
      const text = expected.origin === OutputOrigin.WRITER ? withoutPageNumber(raw, number) : raw;
      texts.push(text);
      if (!hasVisual && text.length === 0) {
        const { fnArray, argsArray } = await page.getOperatorList();
        // Glyphs that could not be read back as text are still something a person sees.
        hasVisual = fnArray.some(
          (code, index) =>
            paint.has(code) ||
            (raw.length === 0 && show.has(code) && paintsGlyphs(argsArray.at(index))),
        );
      }
    }
    return {
      text: texts.filter((text) => text.length > 0).join('\n'),
      hasVisual,
      pages: document.numPages,
    };
  } catch (error) {
    if (error instanceof VerifyFailure) {
      throw error;
    }
    const locked = error instanceof Error && error.name === 'PasswordException';
    throw failed(locked ? VerifyCheck.PROTECTED : VerifyCheck.CORRUPT);
  } finally {
    signal.removeEventListener('abort', stop);
    await task.destroy();
  }
};
