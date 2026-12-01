import { useCallback, useEffect, useState } from 'react';

import type { UseOverflowTabStopReturn } from '@/types/scroll-region.types';

/**
 * Makes a scroll box a tab stop only while its content overflows it (WCAG 2.1.1). Chrome and
 * Firefox focus a scroller by themselves, Safari does not; a box that does not scroll stays out of
 * the tab order for everyone.
 */
export function useOverflowTabStop(): UseOverflowTabStopReturn {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const scrollRef = useCallback((node: HTMLElement | null): void => setElement(node), []);

  useEffect(() => {
    if (element === null) {
      return;
    }
    const measure = (): void =>
      setIsOverflowing(
        element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth,
      );
    measure();
    // The box and its content both decide: a late font or translation can start the overflow.
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, [element]);

  return { scrollRef, tabIndex: isOverflowing ? 0 : undefined };
}
