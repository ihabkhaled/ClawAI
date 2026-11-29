import { LineMarkerSpace } from '@/enums/line-marker-space.enum';
import type { LineMarkerShape, MarkdownLinkShape } from '@/types/markdown-scan.types';

/**
 * The shapes the linear markdown scanners read (2026-11-29). Each one replaces a regex that
 * re-read the rest of the text from every `[` or every blank line, which froze a tab for 10 to 25
 * seconds on 200,000 characters.
 */

/** `![alt](src)`: alt and address may be empty. */
export const MARKDOWN_IMAGE_SHAPE: MarkdownLinkShape = Object.freeze({
  image: true,
  labelMin: 0,
  urlMin: 0,
  urlStopsAtSpace: false,
});

/** `[label](url)` with a label and an address (the answer's plain-text export). */
export const MARKDOWN_LINK_SHAPE: MarkdownLinkShape = Object.freeze({
  image: false,
  labelMin: 1,
  urlMin: 1,
  urlStopsAtSpace: false,
});

/** `[label](url)` whose address has no space (Thread exports). */
export const MARKDOWN_LINK_NO_SPACE_SHAPE: MarkdownLinkShape = Object.freeze({
  image: false,
  labelMin: 1,
  urlMin: 1,
  urlStopsAtSpace: true,
});

/** `[label](url)` where either part may be empty (a heading's table-of-contents text). */
export const MARKDOWN_LINK_LOOSE_SHAPE: MarkdownLinkShape = Object.freeze({
  image: false,
  labelMin: 0,
  urlMin: 0,
  urlStopsAtSpace: false,
});

/** `- item`, `* item`, `+ item` at a line start: the marker and every space after it. */
export const MARKDOWN_BULLET_MARKER: LineMarkerShape = Object.freeze({
  markers: new Set(['-', '*', '+']),
  space: LineMarkerSpace.REQUIRED_RUN,
});

/** `> quote` at a line start: the marker and at most one space after it. */
export const MARKDOWN_QUOTE_MARKER: LineMarkerShape = Object.freeze({
  markers: new Set(['>']),
  space: LineMarkerSpace.OPTIONAL_ONE,
});

/** The characters that end a line for a regex's `^`, `$` (multiline) and `.`. */
export const LINE_TERMINATOR_CHARS: ReadonlySet<string> = new Set(['\n', '\r', '\u2028', '\u2029']);

/** What a table pipe and the spaces around it become in plain text. */
export const PLAIN_TEXT_TABLE_PIPE = '  ';
