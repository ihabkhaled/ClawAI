import type { FileRenderLimits } from '../types/file-render.types';
import { parseCompleteDocument } from '../utilities/content-completeness.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { documentMeta } from '../utilities/markdown-document.utility';
import { buildDeck } from '../utilities/pptx-deck.utility';

/** Markdown to a slide deck: a slide per heading (F3b, ADR-108). */
export const convertToPptx = async (
  markdown: string,
  title: string | null = null,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Promise<Buffer> => {
  const blocks = parseCompleteDocument(markdown, limits);
  return buildDeck(blocks, documentMeta(blocks, title), limits);
};
