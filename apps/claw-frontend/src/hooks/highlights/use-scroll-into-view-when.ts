import { useCallback, useEffect, useState } from 'react';

/** A ref that scrolls its element into view and focuses it once `active` is true. */
export function useScrollIntoViewWhen(active: boolean): (node: HTMLElement | null) => void {
  const [element, setElement] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (active && element !== null) {
      element.scrollIntoView?.({ block: 'start' });
      element.focus({ preventScroll: true });
    }
  }, [active, element]);

  return useCallback((node: HTMLElement | null): void => setElement(node), []);
}
