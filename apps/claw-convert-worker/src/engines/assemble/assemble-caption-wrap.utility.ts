import type { CaptionToken, ScriptStyle } from './assemble.types';

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** User-perceived characters: a letter with its marks counts once. */
export function graphemesOf(text: string): string[] {
  return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

/**
 * The pieces a line may be broken between. Spaced scripts break at spaces. Unspaced ones also break
 * before each word, so punctuation stays on the line of the word it follows.
 */
export function captionTokens(text: string, style: ScriptStyle): CaptionToken[] {
  const spaced = text.split(' ').filter((word) => word !== '');
  if (!style.isUnspaced) {
    return spaced.map((word) => ({ text: word, hasSpaceBefore: true }));
  }
  const segmenter = new Intl.Segmenter(style.wordLocale, { granularity: 'word' });
  return spaced.flatMap((word) => {
    const pieces: CaptionToken[] = [];
    for (const part of segmenter.segment(word)) {
      const last = pieces.at(-1);
      if (last !== undefined && part.isWordLike !== true) {
        last.text += part.segment;
      } else {
        pieces.push({ text: part.segment, hasSpaceBefore: last === undefined });
      }
    }
    return pieces;
  });
}

/** Greedy wrap to `limit` graphemes a line. A single piece longer than a line is cut. */
export function wrapCaption(text: string, style: ScriptStyle, limit: number): string[] {
  const lines: string[] = [];
  let line = '';
  let length = 0;
  const close = (): void => {
    if (line !== '') {
      lines.push(line);
    }
    line = '';
    length = 0;
  };
  for (const token of captionTokens(text, style)) {
    const graphemes = graphemesOf(token.text);
    const space = line !== '' && token.hasSpaceBefore ? ' ' : '';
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
