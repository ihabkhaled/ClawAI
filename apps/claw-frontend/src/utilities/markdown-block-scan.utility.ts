import {
  MARKDOWN_ATX_START,
  MARKDOWN_CODE_INDENT,
  MARKDOWN_FENCE_CLOSE,
  MARKDOWN_FENCE_OPEN,
  MARKDOWN_LINK_DEFINITION,
  MARKDOWN_SETEXT_UNDERLINE,
} from '@/constants/markdown-table.constants';
import { MarkdownBlockKind } from '@/enums/markdown-block-kind.enum';
import type {
  MarkdownCursor,
  MarkdownIndent,
  MarkdownLine,
  MarkdownOpenBlock,
  MarkdownScanState,
} from '@/types/markdown-table.types';
import {
  isThematicBreak,
  matchContainers,
  openContainers,
  readIndent,
} from '@/utilities/markdown-container-scan.utility';
import { htmlBlockEndsOn, htmlBlockStart } from '@/utilities/markdown-html-block.utility';

function describe(
  line: string,
  cursor: MarkdownCursor,
  flags: { isCode?: boolean; endsTable?: boolean; isLazy?: boolean; isHeading?: boolean },
): MarkdownLine {
  const indent = readIndent(line, cursor);
  return {
    isCode: flags.isCode ?? false,
    endsTable: flags.endsTable ?? false,
    isLazy: flags.isLazy ?? false,
    movedContainers: false,
    isHeading: flags.isHeading ?? false,
    indent: indent.columns,
    content: line.slice(cursor.position),
    contentStart: indent.position,
  };
}

/** The fence `text` opens, if any. A backtick fence cannot hold a backtick in its info string. */
function fenceOpening(text: string): string | null {
  const marker = MARKDOWN_FENCE_OPEN.exec(text)?.[0];
  if (marker === undefined) {
    return null;
  }
  return marker.startsWith('`') && text.includes('`', marker.length) ? null : marker;
}

/** Reads a line that falls inside an open fenced or HTML block, and closes the block if it ends. */
function continueVerbatim(
  state: MarkdownScanState,
  open: Extract<MarkdownOpenBlock, { kind: MarkdownBlockKind.Fence | MarkdownBlockKind.Html }>,
  line: string,
  cursor: MarkdownCursor,
): MarkdownLine | null {
  const indent = readIndent(line, cursor);
  const text = line.slice(indent.position);
  if (open.kind === MarkdownBlockKind.Fence) {
    const closes =
      indent.columns < MARKDOWN_CODE_INDENT &&
      MARKDOWN_FENCE_CLOSE.test(text) &&
      text.startsWith(open.marker);
    if (closes) {
      state.open = { kind: MarkdownBlockKind.None };
    }
    return describe(line, cursor, { isCode: true, endsTable: true });
  }
  if (open.ends === null) {
    // A blank line closes this kind; it is then read as an ordinary blank line.
    return text === '' ? null : describe(line, cursor, { isCode: true, endsTable: true });
  }
  if (htmlBlockEndsOn(text, open.ends)) {
    state.open = { kind: MarkdownBlockKind.None };
  }
  return describe(line, cursor, { isCode: true, endsTable: true });
}

function isDefinitionOnly(state: MarkdownScanState): boolean {
  return 'isDefinition' in state.open && state.open.isDefinition === true;
}

/** Records a line of plain text as part of a paragraph. */
function continueParagraph(state: MarkdownScanState, text: string): void {
  const couldBeDefinition =
    state.open.kind !== MarkdownBlockKind.Paragraph || isDefinitionOnly(state);
  state.open = {
    kind: MarkdownBlockKind.Paragraph,
    isDefinition: couldBeDefinition && MARKDOWN_LINK_DEFINITION.test(text),
  };
}

/** The block a line starts that ends any paragraph or table before it, or null for plain text. */
function startBlock(
  state: MarkdownScanState,
  line: string,
  cursor: MarkdownCursor,
  indent: MarkdownIndent,
): MarkdownLine | null {
  const inParagraph = state.open.kind === MarkdownBlockKind.Paragraph;
  const text = line.slice(indent.position);
  if (indent.columns >= MARKDOWN_CODE_INDENT) {
    if (inParagraph) {
      return null;
    }
    state.open = { kind: MarkdownBlockKind.IndentedCode };
    return describe(line, cursor, { isCode: true, endsTable: true });
  }
  const marker = fenceOpening(text);
  if (marker !== null) {
    state.open = { kind: MarkdownBlockKind.Fence, marker };
    return describe(line, cursor, { isCode: true, endsTable: true });
  }
  const html = htmlBlockStart(text, inParagraph);
  if (html !== null) {
    const endedHere = html.ends !== null && htmlBlockEndsOn(text, html.ends);
    state.open = endedHere
      ? { kind: MarkdownBlockKind.None }
      : { kind: MarkdownBlockKind.Html, ends: html.ends };
    return describe(line, cursor, { isCode: true, endsTable: true });
  }
  const isHeading =
    MARKDOWN_ATX_START.test(text) ||
    isThematicBreak(text) ||
    (inParagraph && !isDefinitionOnly(state) && MARKDOWN_SETEXT_UNDERLINE.test(text));
  if (!isHeading) {
    return null;
  }
  state.open = { kind: MarkdownBlockKind.None };
  return describe(line, cursor, { endsTable: true, isHeading: true });
}

/** Whether a line outside some open container still belongs to the paragraph inside it. */
function isLazyLine(state: MarkdownScanState, line: string, cursor: MarkdownCursor): boolean {
  if (state.open.kind !== MarkdownBlockKind.Paragraph) {
    return false;
  }
  const indent = readIndent(line, cursor);
  const text = line.slice(indent.position);
  if (text === '') {
    return false;
  }
  return (
    indent.columns >= MARKDOWN_CODE_INDENT ||
    (fenceOpening(text) === null &&
      htmlBlockStart(text, false) === null &&
      !MARKDOWN_ATX_START.test(text) &&
      !isThematicBreak(text))
  );
}

/**
 * A lone tag leaving a quoted or listed paragraph. The parser reads it as an HTML block that stays
 * with those containers, until a blank line or a line that leaves them.
 */
function isLeavingLoneTag(state: MarkdownScanState, line: string, cursor: MarkdownCursor): boolean {
  const text = line.slice(readIndent(line, cursor).position);
  return (
    state.open.kind === MarkdownBlockKind.Paragraph &&
    htmlBlockStart(text, true) === null &&
    htmlBlockStart(text, false) !== null
  );
}

/** Reads a line that opens no container. */
function readLeaf(
  state: MarkdownScanState,
  line: string,
  cursor: MarkdownCursor,
  containersEnded: boolean,
): MarkdownLine {
  const indent = readIndent(line, cursor);
  if (indent.position >= line.length) {
    // Indented code runs on through blank lines, and micromark keeps treating it as unfinished.
    if (state.open.kind !== MarkdownBlockKind.IndentedCode || containersEnded) {
      state.open = { kind: MarkdownBlockKind.None };
    }
    return describe(line, cursor, { endsTable: true });
  }
  const started = startBlock(state, line, cursor, indent);
  if (started !== null) {
    return containersEnded ? { ...started, endsTable: true, movedContainers: true } : started;
  }
  if (state.open.kind !== MarkdownBlockKind.Table || containersEnded) {
    continueParagraph(state, line.slice(indent.position));
  }
  return {
    ...describe(line, cursor, { endsTable: containersEnded }),
    movedContainers: containersEnded,
  };
}

/** Read through a function so that a block opened by an earlier call is not narrowed away. */
function readOpenKind(state: MarkdownScanState): MarkdownBlockKind {
  return state.open.kind;
}

/** Reads a line that left a quote or list without opening another. */
function readAfterLeaving(
  state: MarkdownScanState,
  line: string,
  matched: number,
  cursor: MarkdownCursor,
): MarkdownLine {
  const leftTable = state.open.kind === MarkdownBlockKind.Table;
  state.containers.length = matched;
  state.open = { kind: MarkdownBlockKind.None };
  const info = readLeaf(state, line, cursor, true);
  // Indented code reached this way does not stop a following list item from starting.
  if (readOpenKind(state) === MarkdownBlockKind.IndentedCode) {
    state.open = { kind: MarkdownBlockKind.None };
  }
  // micromark reads the two lines after such a table as lazy, so neither can underline a header.
  if (leftTable) {
    state.lazyLines = 2;
  }
  return info;
}

function readLine(state: MarkdownScanState, line: string): MarkdownLine {
  const { matched, cursor } = matchContainers(line, state.containers);
  const allMatched = matched === state.containers.length;
  const { open } = state;
  if (open.kind === MarkdownBlockKind.Fence || open.kind === MarkdownBlockKind.Html) {
    if (allMatched) {
      const verbatim = continueVerbatim(state, open, line, cursor);
      if (verbatim !== null) {
        return verbatim;
      }
    }
    state.open = { kind: MarkdownBlockKind.None };
  }
  const containers = openContainers(state, line, matched, cursor);
  if (containers.opened) {
    return {
      ...readLeaf(state, line, containers.cursor, true),
      endsTable: true,
      movedContainers: true,
    };
  }
  if (!allMatched) {
    if (isLazyLine(state, line, cursor)) {
      return describe(line, cursor, { isLazy: true });
    }
    if (isLeavingLoneTag(state, line, cursor)) {
      state.open = { kind: MarkdownBlockKind.Html, ends: null };
      return describe(line, cursor, { isCode: true, endsTable: true });
    }
    return readAfterLeaving(state, line, matched, cursor);
  }
  return readLeaf(state, line, cursor, false);
}

/**
 * Reads one markdown line: which containers it is in, whether it is code, and whether it ends a
 * table. It models only the block structure that decides that. One pass over the line.
 */
export function scanMarkdownLine(state: MarkdownScanState, line: string): MarkdownLine {
  const info = readLine(state, line);
  if (state.open.kind !== MarkdownBlockKind.Paragraph) {
    state.lazyLines = 0;
    return info;
  }
  if (state.lazyLines === 0) {
    return info;
  }
  state.lazyLines -= 1;
  return { ...info, isLazy: true };
}
