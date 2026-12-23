import { ContentKind } from '../enums/content-kind.enum';
import type { FileRenderLimits } from '../types/file-render.types';
import { assertCompleteContent } from '../utilities/content-completeness.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';

export const convertToTxt = (
  content: string,
  limits: FileRenderLimits = defaultFileRenderLimits(),
): Buffer => {
  assertCompleteContent(content, ContentKind.PLAIN, limits);
  return Buffer.from(content, 'utf-8');
};
