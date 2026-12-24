import type { FileRenderLimits } from '../types/file-render.types';
import { parseCompleteDocument } from '../utilities/content-completeness.utility';
import { tabularBlocks } from '../utilities/document-table.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { documentMeta } from '../utilities/markdown-document.utility';
import { buildWorkbook } from '../utilities/xlsx-workbook.utility';

/** Markdown to an Excel workbook: one sheet per table (F3b, ADR-108). */
export const convertToXlsx = async (
  markdown: string,
  title: string | null = null,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Promise<Buffer> => {
  const blocks = tabularBlocks(parseCompleteDocument(markdown, limits), markdown);
  return buildWorkbook(blocks, documentMeta(blocks, title), limits);
};
