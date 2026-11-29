import { HighlightRenditionAspect } from '@claw/shared-types';

import {
  HIGHLIGHT_MEDIA_NAME_HIDDEN_PATTERN,
  HIGHLIGHT_MEDIA_NAME_MAX_CHARS,
  HIGHLIGHT_MEDIA_NAME_MAX_INPUT_CHARS,
  HIGHLIGHT_MEDIA_NAME_RESERVED_PATTERN,
  HIGHLIGHT_STORE_EXTENSIONS,
} from '../constants/highlight-delivery.constants';
import type { HighlightMediaNameInput } from '../types/highlight-delivery.types';

/** The title as the start of a file name, or '' when nothing usable is left. */
function titleName(title: string): string {
  const cleaned = title
    .slice(0, HIGHLIGHT_MEDIA_NAME_MAX_INPUT_CHARS)
    .replaceAll(HIGHLIGHT_MEDIA_NAME_RESERVED_PATTERN, ' ')
    .replaceAll(HIGHLIGHT_MEDIA_NAME_HIDDEN_PATTERN, ' ')
    .replaceAll(/\s+/gu, ' ');
  // Cut by code points, then drop the leading dots (a hidden file) and the spaces around.
  let name = [...cleaned].slice(0, HIGHLIGHT_MEDIA_NAME_MAX_CHARS).join('').trim();
  while (name.startsWith('.')) name = name.slice(1).trimStart();
  return name;
}

/** `<clip title>-portrait.mp4`. The result goes through `contentDispositionHeader`. */
export function highlightMediaFileName(input: HighlightMediaNameInput): string {
  const base = titleName(input.title) || `clip-${String(input.rank + 1)}`;
  const shape = input.aspect === HighlightRenditionAspect.PORTRAIT ? 'portrait' : 'landscape';
  return `${base}-${shape}.${HIGHLIGHT_STORE_EXTENSIONS[input.kind] ?? 'bin'}`;
}
