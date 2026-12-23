import { ContentKind } from '../enums/content-kind.enum';
import type { FileRenderLimits } from '../types/file-render.types';
import { assertCompleteContent } from '../utilities/content-completeness.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { parseMarkdownDocument } from '../utilities/markdown-document.utility';
import { buildBundle } from '../utilities/zip-bundle.utility';

/** Markdown to a zip: README, code files and table CSVs (F3b, ADR-108). */
export const convertToZip = async (
  markdown: string,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Promise<Buffer> => {
  assertCompleteContent(markdown, ContentKind.MARKDOWN, limits);
  return buildBundle(markdown, parseMarkdownDocument(markdown), limits);
};
