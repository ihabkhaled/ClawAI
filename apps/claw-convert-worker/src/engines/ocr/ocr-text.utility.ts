import { BETWEEN_SPACELESS, LETTER, RTL_LETTER, XML_FORBIDDEN } from './ocr.constants';

/** Tidies recognised text: no spaces inside Chinese, Japanese or Thai runs, no blank-line pile-ups. */
export function cleanText(text: string): string {
  return (
    text
      .replaceAll(/\r\n?/gu, '\n')
      .replaceAll(XML_FORBIDDEN, '')
      .replaceAll(BETWEEN_SPACELESS, '')
      // The look-behind lets each run be tried once, from its start.
      .replaceAll(/(?<![ \t])[ \t]+$/gmu, '')
      .replaceAll(/\n{3,}/gu, '\n\n')
      .trim()
  );
}

export function joinWords(words: readonly string[]): string {
  return words.join(' ').replaceAll(BETWEEN_SPACELESS, '');
}

/** Most letters are right-to-left. */
export function isRightToLeft(text: string): boolean {
  const letters = text.match(LETTER)?.length ?? 0;
  return letters > 0 && (text.match(RTL_LETTER)?.length ?? 0) * 2 > letters;
}
