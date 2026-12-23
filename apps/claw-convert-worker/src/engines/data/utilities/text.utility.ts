import { FileErrorCode } from '@claw/shared-types';
import iconv from 'iconv-lite';

import { DataError } from '../data.error';
import { legacyEncoding } from './encoding.utility';

function utf8(bytes: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function utf16(bytes: Buffer): string | null {
  const little = bytes[0] === 0xff && bytes[1] === 0xfe;
  const big = bytes[0] === 0xfe && bytes[1] === 0xff;
  return little || big ? iconv.decode(bytes, little ? 'utf16-le' : 'utf16-be') : null;
}

/** UTF-16 saved without its mark: one of the two byte orders gives lines and commas and nothing odd. */
function unmarkedUtf16(bytes: Buffer): string | null {
  const readings = ['utf-16le', 'utf-16be'].map((encoding) => {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      return '';
    }
  });
  const isText = (text: string): boolean =>
    /[\n\r,;\t]/.test(text) && !/[^\P{C}\n\r\t\p{Cf}]/u.test(text);
  return readings.find((text) => isText(text)) ?? null;
}

/** Signs no text of any encoding has; an escape or an old end-of-file mark may be there. */
function isNoise(bytes: Buffer): boolean {
  return bytes.some(
    (byte) => byte < 0x09 || (byte > 0x0d && byte < 0x1a) || (byte > 0x1b && byte < 0x20),
  );
}

function guessed(bytes: Buffer): string {
  const encoding = isNoise(bytes) ? null : legacyEncoding(bytes);
  if (encoding === null) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'encoding' });
  }
  return iconv.decode(bytes, encoding);
}

/** UTF-8, UTF-16, else a detected legacy code page. Binary is never read as text. */
export function decodeText(bytes: Buffer): string {
  const wide = utf16(bytes) ?? (bytes.includes(0) ? unmarkedUtf16(bytes) : null);
  if (wide === null && bytes.includes(0)) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'binary' });
  }
  const text = wide ?? utf8(bytes) ?? guessed(bytes);
  const clean = text.startsWith('\uFEFF') ? text.slice(1) : text;
  if (clean.trim() === '') {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'empty' });
  }
  return clean;
}
