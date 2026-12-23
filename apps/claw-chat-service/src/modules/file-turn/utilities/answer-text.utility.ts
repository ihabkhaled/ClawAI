import { DIGIT_ZEROS } from '../constants/file-confirm.constants';

/** The same words however they are typed: case, accents, Arabic spelling, long letters, digits. */
export function answerText(text: string): string {
  return (
    text
      .normalize('NFKD')
      .replaceAll(/[\u0300-\u036F]|\u0640|[\u064B-\u065F]|\u0670|\uFE0F|[\u200B-\u200F]/gu, '')
      .replaceAll(/\p{Emoji_Modifier}|['’‘`]/gu, '')
      .normalize('NFC')
      .toLowerCase()
      .replaceAll(/[ىی]/gu, 'ي')
      .replaceAll('ک', 'ك')
      .replaceAll('ة', 'ه')
      .replaceAll(/\p{Nd}/gu, asciiDigit)
      // "yesss", "ايوووه".
      .replaceAll(/(\p{L})\1{2,}/gu, '$1')
      // A dot stays only inside a name: "tar.gz".
      // oxlint-disable-next-line security/detect-unsafe-regex -- single characters, nothing repeats
      .replaceAll(/(?<![\p{L}\p{N}])\.|\.(?![\p{L}\p{N}])|[^\P{P}.]/gu, ' ')
      .replaceAll(/\s+/gu, ' ')
      .trim()
  );
}

/** Arabic, Persian, Hindi and Thai digits as 0-9; everything else as typed. */
export function asciiDigits(text: string): string {
  return text.replaceAll(/\p{Nd}/gu, asciiDigit);
}

function asciiDigit(digit: string): string {
  const code = digit.codePointAt(0) ?? 0;
  const zero = DIGIT_ZEROS.find((start) => code >= start && code < start + 10);
  return zero === undefined ? digit : String(code - zero);
}
