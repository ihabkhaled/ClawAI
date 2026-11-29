import {
  MARKDOWN_CODE_INDENT,
  MARKDOWN_FOOTNOTE_DEFINITION,
  MARKDOWN_LIST_MARKER,
  MARKDOWN_MAX_CONTAINER_DEPTH,
  MARKDOWN_TAB_STOP,
  MARKDOWN_THEMATIC_BREAK,
} from '@/constants/markdown-table.constants';
import { MarkdownBlockKind } from '@/enums/markdown-block-kind.enum';
import type {
  MarkdownContainer,
  MarkdownCursor,
  MarkdownIndent,
  MarkdownScanState,
} from '@/types/markdown-table.types';

/** The spaces and tabs at the cursor. A tab runs to the next stop of four columns. */
export function readIndent(
  line: string,
  cursor: MarkdownCursor,
  maxColumns = Number.POSITIVE_INFINITY,
): MarkdownIndent {
  let { position, column } = cursor;
  while (column - cursor.column < maxColumns) {
    const char = line[position];
    if (char !== ' ' && char !== '\t') {
      break;
    }
    const width = char === ' ' ? 1 : MARKDOWN_TAB_STOP - (column % MARKDOWN_TAB_STOP);
    const room = maxColumns - (column - cursor.column);
    // A tab wider than what is asked for stays under the cursor: its rest is still indentation.
    if (width > room) {
      column += room;
      break;
    }
    column += width;
    position += 1;
  }
  return { columns: column - cursor.column, position, column };
}

function isBlankFrom(line: string, position: number): boolean {
  return readIndent(line, { position, column: 0 }).position >= line.length;
}

export function isThematicBreak(text: string): boolean {
  return MARKDOWN_THEMATIC_BREAK.test(text.replaceAll(' ', '').replaceAll('\t', ''));
}

/** The cursor past `container`'s prefix on this line, or null when the line is outside it. */
function continueContainer(
  line: string,
  cursor: MarkdownCursor,
  container: MarkdownContainer,
): MarkdownCursor | null {
  const indent = readIndent(line, cursor);
  if (container.quote) {
    if (indent.columns >= MARKDOWN_CODE_INDENT || line[indent.position] !== '>') {
      return null;
    }
    const position = indent.position + 1;
    const space = line[position] === ' ' ? 1 : 0;
    return { position: position + space, column: indent.column + 1 + space };
  }
  if (indent.position >= line.length) {
    return container.hasContent ? { position: indent.position, column: indent.column } : null;
  }
  if (indent.columns < container.width) {
    return null;
  }
  container.hasContent = true;
  const taken = readIndent(line, cursor, container.width);
  return { position: taken.position, column: taken.column };
}

/** How many open containers this line stays inside, and where its own text starts. */
export function matchContainers(
  line: string,
  containers: readonly MarkdownContainer[],
): { matched: number; cursor: MarkdownCursor } {
  let cursor: MarkdownCursor = { position: 0, column: 0 };
  let matched = 0;
  for (const container of containers) {
    const next = continueContainer(line, cursor, container);
    if (next === null) {
      break;
    }
    cursor = next;
    matched += 1;
  }
  return { matched, cursor };
}

function openList(
  line: string,
  cursor: MarkdownCursor,
  indent: MarkdownIndent,
  interrupts: boolean,
): { container: MarkdownContainer; cursor: MarkdownCursor } | null {
  const rest = line.slice(indent.position);
  const marker = MARKDOWN_LIST_MARKER.exec(rest);
  if (marker === null || isThematicBreak(rest)) {
    return null;
  }
  const afterMarker = {
    position: indent.position + marker[0].length,
    column: indent.column + marker[0].length,
  };
  const spacing = readIndent(line, afterMarker);
  const isEmpty = spacing.position >= line.length;
  if (interrupts && (isEmpty || (marker[1] !== undefined && Number(marker[1]) !== 1))) {
    return null;
  }
  // Four or more spaces after the marker belong to an indented code block inside the item.
  const used = isEmpty || spacing.columns > MARKDOWN_CODE_INDENT ? 1 : spacing.columns;
  const next = isEmpty ? spacing : readIndent(line, afterMarker, used);
  return {
    container: {
      quote: false,
      width: afterMarker.column - cursor.column + used,
      hasContent: !isEmpty,
    },
    cursor: { position: next.position, column: next.column },
  };
}

function isFootnote(container: MarkdownContainer): boolean {
  return !container.quote && container.isFootnote === true;
}

/** The quote, footnote or list item that starts at the cursor, if one does. */
function openContainer(
  line: string,
  cursor: MarkdownCursor,
  interrupts: boolean,
): { container: MarkdownContainer; cursor: MarkdownCursor } | null {
  const indent = readIndent(line, cursor);
  if (indent.columns >= MARKDOWN_CODE_INDENT) {
    return null;
  }
  if (line[indent.position] === '>') {
    const container: MarkdownContainer = { quote: true };
    const next = continueContainer(line, cursor, container);
    return next === null ? null : { container, cursor: next };
  }
  if (line[indent.position] === '[') {
    const footnote = MARKDOWN_FOOTNOTE_DEFINITION.exec(line.slice(indent.position));
    return footnote === null
      ? null
      : {
          container: {
            quote: false,
            width: MARKDOWN_CODE_INDENT,
            hasContent: true,
            isFootnote: true,
          },
          cursor: {
            position: indent.position + footnote[0].length,
            column: indent.column + footnote[0].length,
          },
        };
  }
  return openList(line, cursor, indent, interrupts);
}

/**
 * Opens every container that starts on this line, closing the ones the line left first. Returns
 * the new cursor and whether anything was opened.
 */
export function openContainers(
  state: MarkdownScanState,
  line: string,
  matched: number,
  start: MarkdownCursor,
): { cursor: MarkdownCursor; opened: boolean } {
  let cursor = start;
  let opened = false;
  // A list item may break into a paragraph (or follow indented code) only when it is not empty
  // and, if numbered, is 1. micromark holds every marker on such a line to this.
  const interrupts =
    (state.open.kind === MarkdownBlockKind.Paragraph ||
      state.open.kind === MarkdownBlockKind.IndentedCode) &&
    matched === state.containers.length;
  while ((opened ? state.containers.length : matched) < MARKDOWN_MAX_CONTAINER_DEPTH) {
    const found = openContainer(line, cursor, interrupts);
    if (found === null) {
      return { cursor, opened };
    }
    if (!opened) {
      state.containers.length = matched;
      state.open = { kind: MarkdownBlockKind.None };
      opened = true;
    }
    // A footnote inside a footnote asks for no further indentation.
    if (!(isFootnote(found.container) && state.containers.some(isFootnote))) {
      state.containers.push(found.container);
    }
    cursor = found.cursor;
  }
  return { cursor, opened };
}

export function isBlankAt(line: string, cursor: MarkdownCursor): boolean {
  return isBlankFrom(line, cursor.position);
}
