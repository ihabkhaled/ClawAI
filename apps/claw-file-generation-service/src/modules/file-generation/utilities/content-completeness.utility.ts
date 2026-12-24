import { CsvError, parse } from 'csv-parse/sync';

import {
  CSV_QUOTE_NOT_CLOSED,
  FENCE_LINE,
  JSON_OPENING,
} from '../constants/content-completeness.constants';
import { VISIBLE_CHARACTER } from '../constants/text-safety.constants';
import { ContentKind } from '../enums/content-kind.enum';
import { BlockKind } from '../enums/document-node.enum';
import { FileRenderErrorCode } from '../enums/file-render-error-code.enum';
import { FileRenderError } from '../errors/file-render.error';
import type { FileRenderLimits } from '../types/file-render.types';
import type { DocumentBlock } from '../types/markdown-document.types';
import { blockText, flattenBlocks, parseMarkdownDocument } from './markdown-document.utility';

/**
 * Refuses text that would make a junk file: nothing at all, or an answer that stops inside a code
 * block, a table row, a JSON value or a quoted CSV cell. A half answer must fail, never be saved.
 */
export function assertCompleteContent(
  content: string,
  kind: ContentKind,
  limits: FileRenderLimits,
): void {
  if (!VISIBLE_CHARACTER.test(content)) {
    throw emptyContent();
  }
  if (limits.refuseTruncatedEnabled && isTruncated(content, kind)) {
    throw new FileRenderError(
      FileRenderErrorCode.CONTENT_TRUNCATED,
      'The text was cut off before it finished, so no file was made. Ask for a shorter file or try again.',
    );
  }
}

/**
 * A complete Markdown answer as blocks. Markdown that shows nothing, such as a lone `---` or a
 * heading with no words, is refused: its document would be a blank page.
 */
export function parseCompleteDocument(markdown: string, limits: FileRenderLimits): DocumentBlock[] {
  assertCompleteContent(markdown, ContentKind.MARKDOWN, limits);
  const blocks = parseMarkdownDocument(markdown);
  const isVisible = flattenBlocks(blocks).some((block) =>
    VISIBLE_CHARACTER.test(block.kind === BlockKind.CODE ? block.text : blockText(block)),
  );
  if (!isVisible) {
    throw emptyContent();
  }
  return blocks;
}

function emptyContent(): FileRenderError {
  return new FileRenderError(
    FileRenderErrorCode.EMPTY_CONTENT,
    'There was no text to put in the file.',
  );
}

function isTruncated(content: string, kind: ContentKind): boolean {
  switch (kind) {
    case ContentKind.PLAIN:
      return false;
    case ContentKind.JSON:
      return isCutJson(content);
    case ContentKind.CSV:
      return isCutCsv(content) || isCutMarkdown(content);
    case ContentKind.MARKDOWN:
      return isCutMarkdown(content);
  }
}

function isCutMarkdown(content: string): boolean {
  return hasOpenCodeBlock(content) || hasCutTableRow(content);
}

/**
 * An unclosed fence with code after it. A fence with an info string inside an open one counts as
 * nesting (a README showing a code block), so only a block that never ends is reported.
 */
function hasOpenCodeBlock(content: string): boolean {
  let depth = 0;
  let marker = '';
  let hasBody = false;
  for (const line of content.split('\n')) {
    const fence = FENCE_LINE.exec(line.replace(/\r$/u, ''));
    const run = fence?.[1];
    const info = fence?.[2]?.trim() ?? '';
    if (run === undefined || (run.startsWith('`') && info.includes('`'))) {
      hasBody ||= depth > 0 && line.trim().length > 0;
    } else if (depth === 0) {
      depth = 1;
      marker = run;
      hasBody = false;
    } else if (run.charAt(0) === marker.charAt(0) && run.length >= marker.length) {
      depth += info.length > 0 ? 1 : -1;
    }
  }
  return depth > 0 && hasBody;
}

/** The last line starts a pipe row that never ends, under rows that did. */
function hasCutTableRow(content: string): boolean {
  const lines = content.trimEnd().split('\n');
  const last = lines.at(-1)?.trim() ?? '';
  const previous = lines.at(-2)?.trim() ?? '';
  return (
    last.startsWith('|') &&
    !last.endsWith('|') &&
    previous.length > 1 &&
    previous.startsWith('|') &&
    previous.endsWith('|')
  );
}

/** Text that opens as JSON and ends inside a string or with brackets still open. */
function isCutJson(content: string): boolean {
  if (!JSON_OPENING.test(content)) {
    return false;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (const char of content) {
    if (escaped) {
      escaped = false;
    } else if (inString) {
      escaped = char === '\\';
      inString = char !== '"';
    } else if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      depth += 1;
    } else if (char === '}' || char === ']') {
      depth -= 1;
    }
  }
  return inString || depth > 0;
}

function isCutCsv(content: string): boolean {
  if (!content.includes(',')) {
    return false;
  }
  try {
    parse(content, { relax_column_count: true, skip_empty_lines: true, trim: true });
    return false;
  } catch (error: unknown) {
    if (error instanceof CsvError) {
      return error.code === CSV_QUOTE_NOT_CLOSED;
    }
    throw error;
  }
}
