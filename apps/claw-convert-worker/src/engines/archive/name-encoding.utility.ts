import { analyse } from 'chardet';
import iconv from 'iconv-lite';

import {
  DOS_WESTERN,
  DOUBLE_BYTE_DETECTED,
  HIGH,
  JAPANESE_RUN,
  JAPANESE_RUN_KANA,
  KANA,
  REPLACEMENT,
} from './archive.constants';

// Names in old archives carry no encoding. This is a guess from the byte shapes, used only when the
// bytes are not UTF-8 and the archive does not say so.

export function isUtf8(bytes: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Western names have lone accented letters; other scripts write high bytes next to each other. */
function mostlyAdjacent(bytes: Buffer): boolean {
  let high = 0;
  let adjacent = 0;
  for (const [index, byte] of bytes.entries()) {
    if (byte < HIGH) {
      continue;
    }
    high += 1;
    const before = bytes[index - 1] ?? 0;
    const after = bytes[index + 1] ?? 0;
    adjacent += before >= HIGH || after >= HIGH ? 1 : 0;
  }
  return high > 0 && adjacent * 2 > high;
}

/**
 * The second byte of many katakana is a plain letter, so "テスト" looks like a word with three
 * accents. Several such pairs one after another are Japanese; "château" has one at a time.
 */
function hasJapaneseRun(bytes: Buffer): boolean {
  const japanese = iconv.decode(bytes, 'shift_jis');
  return (
    !japanese.includes(REPLACEMENT) &&
    japanese.split(/[\p{ASCII}]+/u).some((run) => {
      const kana = [...run].filter((character) => KANA.test(character)).length;
      return run.length >= JAPANESE_RUN && kana >= JAPANESE_RUN_KANA;
    })
  );
}

/** CP866 letters: capitals 80-9F, small letters A0-AF and E0-F1. */
function isCyrillicDos(high: readonly number[]): boolean {
  return (
    high.every((byte) => byte <= 0xaf || (byte >= 0xe0 && byte <= 0xf1)) &&
    high.some((byte) => byte > 0x9f)
  );
}

function doubleByte(bytes: Buffer): string | null {
  const japanese = iconv.decode(bytes, 'shift_jis');
  if (KANA.test(japanese) && !japanese.includes(REPLACEMENT)) {
    return 'shift_jis';
  }
  for (const match of analyse(bytes)) {
    const encoding = DOUBLE_BYTE_DETECTED.get(match.name);
    if (encoding !== undefined && !iconv.decode(bytes, encoding).includes(REPLACEMENT)) {
      return encoding;
    }
  }
  return null;
}

/** One guess for all the legacy names of one archive: more text, better guess. */
export function guessLegacyEncoding(names: readonly Buffer[]): string {
  const all = Buffer.concat(names.flatMap((name) => [name, Buffer.from('\n')]));
  if (!mostlyAdjacent(all)) {
    return hasJapaneseRun(all) ? 'shift_jis' : DOS_WESTERN;
  }
  const high = [...all].filter((byte) => byte >= HIGH);
  // Hebrew DOS letters sit in 80-9A only; Russian names also use the small-letter rows above.
  if (high.every((byte) => byte <= 0x9a)) {
    return 'cp862';
  }
  return isCyrillicDos(high) ? 'cp866' : (doubleByte(all) ?? DOS_WESTERN);
}

export function decodeNames(names: readonly { bytes: Buffer; utf8: boolean }[]): string[] {
  const plain = names.map((name) => name.utf8 || isUtf8(name.bytes));
  const legacy = names
    .filter((_name, index) => plain.at(index) === false)
    .map((name) => name.bytes);
  const encoding = legacy.length > 0 ? guessLegacyEncoding(legacy) : DOS_WESTERN;
  return names.map((name, index) =>
    plain.at(index) === false ? iconv.decode(name.bytes, encoding) : name.bytes.toString('utf8'),
  );
}
