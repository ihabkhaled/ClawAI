import type { FileRenderLimits } from '../types/file-render.types';
import { parseCompleteDocument } from '../utilities/content-completeness.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';

export const convertToMarkdown = (
  content: string,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Buffer => {
  parseCompleteDocument(content, limits);
  return Buffer.from(content, 'utf-8');
};
