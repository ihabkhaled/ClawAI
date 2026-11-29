import {
  HIGHLIGHT_CAPTION_CONTROL_PATTERN,
  HIGHLIGHT_CAPTION_EMOJI_LEFTOVERS,
  HIGHLIGHT_CAPTION_EMOJI_PATTERN,
  HIGHLIGHT_CAPTION_FORMAT_PATTERN,
  HIGHLIGHT_CAPTION_LINE_MAX_CHARS,
  HIGHLIGHT_CAPTION_MARK_PILE_PATTERN,
  HIGHLIGHT_CAPTION_SPACE_PATTERN,
  HIGHLIGHT_CAPTION_SYNTAX_REPLACEMENTS,
} from '../constants/highlight-caption-text.constants';

/**
 * The one door for caption text (transcript speech and translation replies, both untrusted) into an
 * ASS or SubRip file. The result is one line with no control or direction character and none of
 * `{ } \ < >`, so it cannot open an override block, start a tag, add a line, section or event, or
 * forge a timing arrow. The only `\N` and right-to-left marks in a document are added by this
 * service afterwards.
 *
 * Order matters: the length is cut first, so every later step works on a bounded string.
 */
export function highlightCaptionText(raw: string): string {
  let text = raw
    .slice(0, HIGHLIGHT_CAPTION_LINE_MAX_CHARS)
    .replaceAll(HIGHLIGHT_CAPTION_CONTROL_PATTERN, ' ')
    .replaceAll(HIGHLIGHT_CAPTION_FORMAT_PATTERN, '')
    .replaceAll(HIGHLIGHT_CAPTION_EMOJI_PATTERN, '');
  for (const leftover of HIGHLIGHT_CAPTION_EMOJI_LEFTOVERS) text = text.replaceAll(leftover, '');
  text = text.replaceAll(HIGHLIGHT_CAPTION_MARK_PILE_PATTERN, '$1').normalize('NFC');
  for (const [syntax, lookAlike] of HIGHLIGHT_CAPTION_SYNTAX_REPLACEMENTS) {
    text = text.replaceAll(syntax, lookAlike);
  }
  // Normalizing can lengthen some characters, so the bound is applied again.
  return text
    .replaceAll(HIGHLIGHT_CAPTION_SPACE_PATTERN, ' ')
    .trim()
    .slice(0, HIGHLIGHT_CAPTION_LINE_MAX_CHARS)
    .replaceAll(HIGHLIGHT_CAPTION_FORMAT_PATTERN, '')
    .trim();
}
