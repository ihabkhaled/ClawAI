import {
  type BoundedMarkdown,
  escapeMarkdown,
  fencedMarkdown,
  plainTextToBoundedMarkdown,
  tableToBoundedMarkdown,
} from '@claw/shared-utilities';

import type { SheetRows, TableLimits } from '../../../common/types/sheet-rows.types';
import { delimitedRows } from '../../../common/utilities/delimited-text.utility';
import {
  LINK_DELIMITER_SAMPLE_CHARS,
  LINK_DELIMITERS,
  LINK_PLAIN_MIME_TYPES,
  LINK_SLIDE_HEADING,
} from '../constants/link-file.constants';

/**
 * A source's own words as Markdown the renderer shows unchanged (ADR-315): tables stay tables, lines
 * stay lines, code stays code, and Markdown marks in the user's text stay characters. Never more is
 * built than the limits allow.
 */
export function sourceMarkdown(
  mimeType: string,
  filename: string,
  text: string,
  limits: TableLimits,
): BoundedMarkdown {
  if (mimeType === 'text/csv' || mimeType === 'text/tab-separated-values') {
    const table = delimitedRows(text, delimiterOf(mimeType, text), limits);
    if (table !== null) {
      const built = tableToBoundedMarkdown(table.rows, limits.maxChars);
      return { markdown: built.markdown, cut: table.cut || built.cut };
    }
  }
  if (filename.toLowerCase().endsWith('.pptx')) {
    const built = plainTextToBoundedMarkdown(text, limits.maxChars);
    return { ...built, markdown: built.markdown.replaceAll(LINK_SLIDE_HEADING, '## $1\n') };
  }
  if (mimeType === 'text/csv' || LINK_PLAIN_MIME_TYPES.has(mimeType)) {
    return plainTextToBoundedMarkdown(text, limits.maxChars);
  }
  const kept = text.slice(0, limits.maxChars);
  const markdown = mimeType === 'text/markdown' ? kept : fencedMarkdown(kept);
  return { markdown, cut: text.length > limits.maxChars };
}

/** One heading and one table per sheet; a sheet with no rows is left out. */
export function sheetsMarkdown(sheets: readonly SheetRows[], maxChars: number): BoundedMarkdown {
  let markdown = '';
  let cut = false;
  for (const sheet of sheets.filter((candidate) => candidate.rows.length > 0)) {
    const heading = `${markdown === '' ? '' : '\n\n'}## ${escapeMarkdown(sheet.name)}\n\n`;
    const room = maxChars - markdown.length - heading.length;
    const table = tableToBoundedMarkdown(sheet.rows, room);
    cut ||= table.cut;
    if (table.markdown === '') {
      break;
    }
    markdown += `${heading}${table.markdown}`;
  }
  return { markdown, cut };
}

/** The separator a CSV really uses: the one its first line holds most of. */
function delimiterOf(mimeType: string, text: string): string {
  if (mimeType === 'text/tab-separated-values') {
    return '\t';
  }
  const sample = text.slice(0, LINK_DELIMITER_SAMPLE_CHARS);
  const end = sample.indexOf('\n');
  const first = end < 0 ? sample : sample.slice(0, end);
  return LINK_DELIMITERS.reduce<string>(
    (best, candidate) =>
      first.split(candidate).length > first.split(best).length ? candidate : best,
    LINK_DELIMITERS[0],
  );
}
