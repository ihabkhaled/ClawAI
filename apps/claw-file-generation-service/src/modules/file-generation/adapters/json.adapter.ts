import { ContentKind } from '../enums/content-kind.enum';
import type { FileRenderLimits } from '../types/file-render.types';
import { assertCompleteContent } from '../utilities/content-completeness.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { firstTableRows } from '../utilities/document-table.utility';

/**
 * Text to JSON. Valid JSON is pretty-printed. A Markdown table becomes an array
 * of objects keyed by its header (F3, ADR-107). Anything else is wrapped as
 * `{ "content": … }`.
 */
export const convertToJson = (
  content: string,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Buffer => {
  assertCompleteContent(content, ContentKind.JSON, limits);
  try {
    const parsed: unknown = JSON.parse(content);
    return Buffer.from(JSON.stringify(parsed, null, 2), 'utf-8');
  } catch {
    const table = firstTableRows(content);
    if (table !== null) {
      const [header = [], ...rows] = table;
      const records = rows.map((row) =>
        Object.fromEntries(header.map((key, index) => [key, row.at(index) ?? ''])),
      );
      return Buffer.from(JSON.stringify(records, null, 2), 'utf-8');
    }
    return Buffer.from(JSON.stringify({ content }, null, 2), 'utf-8');
  }
};
