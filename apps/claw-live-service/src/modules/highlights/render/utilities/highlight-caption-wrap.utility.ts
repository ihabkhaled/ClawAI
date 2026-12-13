import { HighlightRenditionAspect } from '@claw/shared-types';

import {
  HIGHLIGHT_CAPTION_DEFAULT_LINE_LIMITS,
  HIGHLIGHT_CAPTION_LINE_LIMITS,
  HIGHLIGHT_CAPTION_UNSPACED_LANGUAGES,
} from '../constants/highlight-caption-style.constants';
import type { HighlightCaptionToken } from '../types/highlight-caption-wrap.types';

// libass on the production image has no Unicode line breaking, so lines are wrapped here. Input is
// already cleaned and bounded; every step is one pass over it.

export function highlightCaptionLineLimit(
  language: string,
  aspect: HighlightRenditionAspect,
): number {
  const limits =
    new Map(Object.entries(HIGHLIGHT_CAPTION_LINE_LIMITS)).get(language) ??
    HIGHLIGHT_CAPTION_DEFAULT_LINE_LIMITS;
  return aspect === HighlightRenditionAspect.LANDSCAPE ? limits.landscape : limits.portrait;
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** User-perceived characters: a letter with its marks counts once. */
export function highlightGraphemes(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

/**
 * The pieces a line may be broken between. Spaced languages break at spaces. Unspaced ones also
 * break before each word, so punctuation stays on the line of the word it follows.
 */
export function highlightCaptionTokens(text: string, language: string): HighlightCaptionToken[] {
  const spaced = text.split(' ').filter((word) => word !== '');
  if (!HIGHLIGHT_CAPTION_UNSPACED_LANGUAGES.has(language)) {
    return spaced.map((word) => ({ text: word, spaceBefore: true }));
  }
  const segmenter = new Intl.Segmenter(language, { granularity: 'word' });
  return spaced.flatMap((word) => {
    const pieces: HighlightCaptionToken[] = [];
    for (const part of segmenter.segment(word)) {
      const last = pieces.at(-1);
      if (last !== undefined && part.isWordLike !== true) last.text += part.segment;
      else pieces.push({ text: part.segment, spaceBefore: last === undefined });
    }
    return pieces;
  });
}

/** Greedy wrap to `limit` graphemes a line. A single piece longer than a line is cut. */
export function wrapHighlightCaption(text: string, language: string, limit: number): string[] {
  const lines: string[] = [];
  let line = '';
  let length = 0;
  const close = (): void => {
    if (line !== '') lines.push(line);
    line = '';
    length = 0;
  };
  for (const token of highlightCaptionTokens(text, language)) {
    const graphemes = highlightGraphemes(token.text);
    const space = line !== '' && token.spaceBefore ? ' ' : '';
    if (length + space.length + graphemes.length <= limit) {
      line += `${space}${token.text}`;
      length += space.length + graphemes.length;
      continue;
    }
    close();
    for (let at = 0; at < graphemes.length; at += limit) {
      close();
      const piece = graphemes.slice(at, at + limit);
      line = piece.join('');
      length = piece.length;
    }
  }
  close();
  return lines;
}
