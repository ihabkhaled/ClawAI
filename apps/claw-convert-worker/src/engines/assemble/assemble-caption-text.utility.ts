import { CaptionScript } from './assemble.enums';
import {
  CAPTION_READ_MAX_CHARS,
  CONTROL_PATTERN,
  EMOJI_LEFTOVERS,
  EMOJI_PATTERN,
  FORMAT_PATTERN,
  MARK_PILE_PATTERN,
  SCRIPT_PATTERNS,
  SPACE_PATTERN,
  SYNTAX_REPLACEMENTS,
} from './assemble-caption.constants';

/**
 * The one door for caption text into the ASS file. The result is one line with no control or
 * direction character and none of `{ } \`, so it cannot open an override block, start a tag, add a
 * line, section or event. Only `\N` and the right-to-left mark in the document are ours.
 *
 * The length is cut first, so every later step works on a bounded string.
 */
export function captionText(raw: string): string {
  let text = raw
    .slice(0, CAPTION_READ_MAX_CHARS)
    .replaceAll(CONTROL_PATTERN, ' ')
    .replaceAll(FORMAT_PATTERN, '')
    .replaceAll(EMOJI_PATTERN, '');
  for (const leftover of EMOJI_LEFTOVERS) {
    text = text.replaceAll(leftover, '');
  }
  text = text.replaceAll(MARK_PILE_PATTERN, '$1').normalize('NFC');
  for (const [syntax, lookAlike] of SYNTAX_REPLACEMENTS) {
    text = text.replaceAll(syntax, lookAlike);
  }
  return text
    .replaceAll(SPACE_PATTERN, ' ')
    .trim()
    .slice(0, CAPTION_READ_MAX_CHARS)
    .replaceAll(FORMAT_PATTERN, '')
    .trim();
}

/** The script of a caption: the first of the listed ones it holds a letter of, otherwise Latin. */
export function scriptOf(text: string): CaptionScript {
  return SCRIPT_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? CaptionScript.LATIN;
}
