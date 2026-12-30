import { useDeferredValue, useMemo } from 'react';

import type { LiveMarkdownParts } from '@/types/answer-body.types';
import { splitLiveMarkdown } from '@/utilities/live-markdown-parts.utility';

/**
 * The parts of a streaming answer. The deferred value lets typing and scrolling go first when deltas
 * arrive faster than the page can draw them.
 */
export function useLiveMarkdownParts(content: string): LiveMarkdownParts {
  const deferred = useDeferredValue(content);
  return useMemo(() => splitLiveMarkdown(deferred), [deferred]);
}
