import { useEffect, useRef, useState } from 'react';

import { WATCHDOG_SEARCH_DEBOUNCE_MS } from '@/constants/watchdog-explorer.constants';
import { useDebounce } from '@/hooks/common/use-debounce';

/**
 * The text box keeps its own text so typing never waits for the URL; 300 ms after the last key the value
 * is committed (which resets the page). A change that came from outside (Clear filters, a shared link)
 * replaces the text without being committed back.
 */
export function useWatchdogSearchInput(
  committed: string,
  commit: (value: string) => void,
): { text: string; setText: (value: string) => void } {
  const [text, setText] = useState(committed);
  const debounced = useDebounce(text, WATCHDOG_SEARCH_DEBOUNCE_MS);
  const committedRef = useRef(committed);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(() => {
    if (debounced !== committedRef.current) {
      commitRef.current(debounced);
    }
  }, [debounced]);

  useEffect(() => {
    committedRef.current = committed;
    setText(committed);
  }, [committed]);

  return { text, setText };
}
