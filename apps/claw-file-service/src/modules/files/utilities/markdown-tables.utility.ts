import type { TableLimits } from '../../../common/types/sheet-rows.types';
import {
  MARKDOWN_DELIMITER_CHARS,
  MARKDOWN_LIST_MARK,
  MARKDOWN_QUOTE_MARKS,
} from '../constants/link-file.constants';

/**
 * True when every pipe table in Markdown that is passed to the renderer unchanged stays within the
 * limits. The renderer pads each row to the header's width, so a short file with a wide header costs
 * gigabytes. Counted without parsing: a delimiter row gives the columns, and every line up to the
 * next blank one is a row. It can only over-count.
 */
export function fitsTableLimits(markdown: string, limits: TableLimits): boolean {
  let columns = 0;
  let cells = 0;
  for (const raw of markdown.split('\n')) {
    const line = raw
      .replace(MARKDOWN_QUOTE_MARKS, '')
      .replace(MARKDOWN_LIST_MARK, '')
      .replace(MARKDOWN_QUOTE_MARKS, '')
      .trimEnd();
    if (line === '') {
      columns = 0;
      continue;
    }
    if (MARKDOWN_DELIMITER_CHARS.test(line) && line.includes('-') && line.includes('|')) {
      columns = line.split('|').filter((part) => part.includes('-')).length;
      if (columns > limits.maxColumns) {
        return false;
      }
    }
    cells += columns;
    if (cells > limits.maxCells) {
      return false;
    }
  }
  return true;
}
