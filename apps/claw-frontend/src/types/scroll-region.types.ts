import type { ReactNode } from 'react';

export type UseOverflowTabStopReturn = {
  scrollRef: (node: HTMLElement | null) => void;
  tabIndex: number | undefined;
};

export type ScrollRegionProps = {
  /** The accessible name of the region. */
  label: string;
  className: string;
  testId?: string;
  children: ReactNode;
};
