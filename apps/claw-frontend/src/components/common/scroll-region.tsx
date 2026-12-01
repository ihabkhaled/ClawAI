'use client';

import type { ReactElement } from 'react';

import { useOverflowTabStop } from '@/hooks/common/use-overflow-tab-stop';
import type { ScrollRegionProps } from '@/types/scroll-region.types';

/** A named box that scrolls; the keyboard can reach it whenever there is something to scroll. */
export function ScrollRegion({
  label,
  className,
  testId,
  children,
}: ScrollRegionProps): ReactElement {
  const { scrollRef, tabIndex } = useOverflowTabStop();
  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={label}
      tabIndex={tabIndex}
      className={className}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
