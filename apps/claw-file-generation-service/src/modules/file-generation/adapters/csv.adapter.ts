import { csvSafeCell } from '@claw/shared-types';
import { stringify } from 'csv-stringify/sync';

import { NON_ASCII, UTF8_BOM } from '../constants/text-safety.constants';
import { ContentKind } from '../enums/content-kind.enum';
import type { FileRenderLimits } from '../types/file-render.types';
import { assertCompleteContent } from '../utilities/content-completeness.utility';
import { csvRows, lineRows, padRows, stackTables } from '../utilities/csv-rows.utility';
import { rowsOfBlock } from '../utilities/document-table.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { flattenBlocks, parseMarkdownDocument } from '../utilities/markdown-document.utility';

/**
 * Text to CSV (F3, ADR-107/108).
 * - The Markdown tables of the answer become the CSV, header first.
 * - Text that already is CSV is parsed and written again.
 * - Anything else becomes one column, a line per row.
 *
 * Every cell passes `csvSafeCell`, so a cell such as `=HYPERLINK(...)` from a
 * model opens as text in a spreadsheet, not as a formula (CSV injection).
 * A file with non-English text starts with a BOM, or Excel shows mojibake.
 * Numbers are written as the answer wrote them, never re-formatted.
 */
export const convertToCsv = (
  content: string,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Buffer => {
  assertCompleteContent(content, ContentKind.CSV, limits);
  const tables = flattenBlocks(parseMarkdownDocument(content)).flatMap((block) => {
    const rows = rowsOfBlock(block);
    return rows === null ? [] : [rows];
  });
  const rows = tables.length > 0 ? stackTables(tables) : (csvRows(content) ?? lineRows(content));
  const csv = stringify(padRows(rows).map((row) => row.map(csvSafeCell)));
  const bom = limits.csvBomEnabled && NON_ASCII.test(csv) ? UTF8_BOM : '';
  return Buffer.from(`${bom}${csv}`, 'utf-8');
};
