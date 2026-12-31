import { useCallback, useEffect, useState } from 'react';

/**
 * A ref that scrolls its element into view and focuses it once `active` is true. The jump is never animated.
 * `block: 'nearest'` moves only as far as needed, and not at all for an element already on screen.
 */
export function useScrollIntoViewWhen(
  active: boolean,
  block: ScrollLogicalPosition = 'start',
): (node: HTMLElement | null) => void {
  const [element, setElement] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (active && element !== null) {
      element.scrollIntoView?.({ block });
      element.focus({ preventScroll: true });
    }
  }, [active, element, block]);

  return useCallback((node: HTMLElement | null): void => setElement(node), []);
}
