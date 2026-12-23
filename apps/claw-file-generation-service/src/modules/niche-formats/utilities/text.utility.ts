import { LimitUnit } from '../../../common/enums';
import { RTL_LANGUAGES } from '../constants/niche.constants';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';

/**
 * Strict decoding of a text input: UTF-8 (with or without BOM) or UTF-16 with a BOM. Binary is
 * refused, never decoded as text.
 */
export function decodeText(bytes: Buffer): string {
  const utf16 =
    (bytes[0] === 0xff && bytes[1] === 0xfe && 'utf-16le') ||
    (bytes[0] === 0xfe && bytes[1] === 0xff && 'utf-16be') ||
    'utf-8';
  let text: string;
  try {
    text = new TextDecoder(utf16, { fatal: true }).decode(bytes);
  } catch {
    throw NicheError.corrupt(NicheReason.NOT_TEXT);
  }
  if (text.includes('\0')) {
    throw NicheError.corrupt(NicheReason.NOT_TEXT);
  }
  return text;
}

/** Removes characters no text format or XML part may carry; keeps tab and line breaks. */
export function cleanText(value: string): string {
  return (
    value
      .replaceAll('\r\n', '\n')
      .replaceAll('\r', '\n')
      // eslint-disable-next-line security/detect-unsafe-regex -- a single character class
      .replaceAll(/[^\t\n\u{20}-\u{7E}\u{A0}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, '')
  );
}

export function isRtlLanguage(language: string): boolean {
  return RTL_LANGUAGES.has(language.split('-')[0]?.toLowerCase() ?? '');
}

export function assertCount(got: number, limit: number, what = LimitUnit.ITEMS): void {
  if (got > limit) {
    throw NicheError.limit(limit, got, what);
  }
}
