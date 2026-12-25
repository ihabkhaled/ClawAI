/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import type { Document, Element } from '@xmldom/xmldom';

import { TYPESET_CHARS } from '../constants/office-edit.constants';
import type { TextPiece } from '../types/office-edit.types';
import { layLines } from './lines.utility';
import { elements, setText } from './xml.utility';

/** A text run container: `w:p` in Word, `a:p` in slides, `si` / `is` for spreadsheet strings. */
function ownerOf(node: Element, paragraphNames: ReadonlySet<string>): Element | null {
  let current = node.parentNode as Element | null;
  while (current?.nodeType === 1) {
    if (paragraphNames.has(current.localName ?? '')) {
      return current;
    }
    current = current.parentNode as Element | null;
  }
  return null;
}

/** What a node shows: its text, a tab or a line break; null when it shows nothing of its own. */
function shownBy(node: Element): string | null {
  if (node.localName === 't') {
    return node.textContent ?? '';
  }
  if (node.localName === 'br' || node.localName === 'cr') {
    return '\n';
  }
  if (node.localName === 'noBreakHyphen') {
    return '-';
  }
  const isRunTab = node.localName === 'tab' && (node.parentNode as Element).localName === 'r';
  return isRunTab ? '\t' : null;
}

/** The visible pieces of one paragraph; tabs and breaks count, but belong to no text node. */
function piecesOf(paragraph: Element, paragraphNames: ReadonlySet<string>): TextPiece[] {
  const pieces: TextPiece[] = [];
  let start = 0;
  for (const node of Array.from(paragraph.getElementsByTagName('*'))) {
    const text = shownBy(node);
    // Text of a nested paragraph (a text box) and phonetic guides belong to someone else.
    if (
      text === null ||
      ownerOf(node, paragraphNames) !== paragraph ||
      (node.parentNode as Element).localName === 'rPh'
    ) {
      continue;
    }
    pieces.push({ node: node.localName === 't' ? node : null, text, start });
    start += text.length;
  }
  return pieces;
}

export function paragraphText(paragraph: Element, names: ReadonlySet<string>): string {
  return piecesOf(paragraph, names)
    .map((piece) => piece.text)
    .join('');
}

/** Text with plain spaces and quotes, letter for letter. */
export function plainText(text: string): string {
  return text
    .replaceAll(/[\u00A0\u2007\u2009\u202F]/gu, ' ')
    .replaceAll(/[\u2018\u2019]/gu, "'")
    .replaceAll(/[\u201C-\u201F]/gu, '"');
}

/** The user's text as a literal pattern; a plain space or quote also finds the typographic ones. */
export function searchPattern(find: string, matchCase: boolean, wholeWord: boolean): RegExp {
  const escaped = find
    .replaceAll(/[$()*+.?[\\\]^{|}]/gu, '\\$&')
    .replaceAll(/[ '"]/gu, (letter) => TYPESET_CHARS.get(letter) ?? letter);
  const source = wholeWord
    ? `(?<![\\p{L}\\p{N}\\p{M}_])${escaped}(?![\\p{L}\\p{N}\\p{M}_])`
    : escaped;
  // The user's text is escaped above: a literal search, so it cannot backtrack.
  // oxlint-disable-next-line security/detect-non-literal-regexp
  return new RegExp(source, matchCase ? 'gu' : 'giu');
}

/**
 * Writes `replacement` over [from, to): it takes the look of the run where the match starts. Returns that
 * text node, or null when the match spans something that is not text.
 */
function splice(
  pieces: TextPiece[],
  from: number,
  to: number,
  replacement: string,
): Element | null {
  const hit = pieces.filter((piece) => piece.start < to && piece.start + piece.text.length > from);
  if (hit.some((piece) => piece.node === null)) {
    return null;
  }
  for (const [index, piece] of hit.entries()) {
    const head = piece.text.slice(0, Math.max(0, from - piece.start));
    const tail = piece.text.slice(Math.max(0, to - piece.start));
    piece.text = `${head}${index === 0 ? replacement : ''}${tail}`;
    setText(piece.node as Element, piece.text);
  }
  return hit[0]?.node ?? null;
}

/** Replaces matches even when a word is split across differently formatted runs. Returns the count. */
export function replaceInPart(
  root: Document,
  names: ReadonlySet<string>,
  pattern: RegExp,
  replacement: string,
): number {
  let count = 0;
  for (const paragraph of [...names].flatMap((name) => elements(root, name))) {
    const pieces = piecesOf(paragraph, names);
    const whole = pieces.map((piece) => piece.text).join('');
    // Right to left, so earlier offsets stay true while later text changes.
    const changed = [...whole.matchAll(pattern)]
      .reverse()
      .map((match) => splice(pieces, match.index, match.index + match[0].length, replacement))
      .filter((node) => node !== null);
    count += changed.length;
    if (/[\n\r\t]/u.test(replacement)) {
      // Last, because the pieces above count on one text node each.
      new Set(changed).forEach(layLines);
    }
  }
  return count;
}
