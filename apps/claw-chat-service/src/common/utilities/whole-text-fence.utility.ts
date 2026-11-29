import type { WholeTextFence } from '../types/whole-text-fence.types';
import { isRegexWhitespace } from './regex-whitespace.utility';

/**
 * Reads a text that is ONE fenced block from its first character to its last:
 * three backticks, an optional `[A-Za-z0-9_-]*` tag, an optional `\r` and an
 * optional `\n`, the body, then three backticks that end the text. Returns the
 * tag and the body (without the whitespace before the closing fence), or null.
 *
 * Exactly the captures of `/^```([A-Za-z0-9_-]*)\r?\n?([\s\S]*?)\s*```$/u`.
 * The lazy body made the regex re-scan a whitespace run from every position
 * inside it when the text did not end with a fence (~17 s on 200,000
 * characters of a model reply); this reads each character once.
 *
 * The tag, `\r` and `\n` can never reach the closing fence (they are not
 * backticks), so any text of six or more characters that starts and ends with
 * three backticks is a whole fence, as it was for the regex.
 */
export function readWholeTextFence(text: string): WholeTextFence | null {
  if (text.length < 6 || !text.startsWith('```') || !text.endsWith('```')) {
    return null;
  }
  let start = 3;
  while (start < text.length && isFenceTagCharacter(text.charCodeAt(start))) {
    start += 1;
  }
  const language = text.slice(3, start);
  if (text.charAt(start) === '\r') {
    start += 1;
  }
  if (text.charAt(start) === '\n') {
    start += 1;
  }
  let end = text.length - 3;
  while (end > start && isRegexWhitespace(text.charCodeAt(end - 1))) {
    end -= 1;
  }
  return { language, body: text.slice(start, end) };
}

/** `[A-Za-z0-9_-]`, the fence tag characters. */
function isFenceTagCharacter(code: number): boolean {
  return (
    (code >= 0x30 && code <= 0x39) ||
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f ||
    code === 0x2d
  );
}
