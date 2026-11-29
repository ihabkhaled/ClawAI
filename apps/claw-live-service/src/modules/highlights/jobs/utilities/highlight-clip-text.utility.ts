import type { HighlightUpdateClipRequest } from '@claw/shared-types';

import type { HighlightClipTextChange } from '../types/highlight-clip-records.types';
import {
  validHighlightDescription,
  validHighlightTags,
  validHighlightTitle,
} from './highlight-text.utility';

/** The checked text to store, or null when any given field breaks its rule. */
export function highlightClipTextChange(
  request: HighlightUpdateClipRequest,
): HighlightClipTextChange | null {
  const change: HighlightClipTextChange = {};
  if (request.title !== undefined) {
    const title = validHighlightTitle(request.title);
    if (title === null) return null;
    change.title = title;
  }
  if (request.description !== undefined) {
    const description = validHighlightDescription(request.description);
    if (description === null) return null;
    change.description = description;
  }
  if (request.tags !== undefined) {
    const tags = validHighlightTags(request.tags);
    if (tags === null) return null;
    change.tags = tags;
  }
  return change;
}
