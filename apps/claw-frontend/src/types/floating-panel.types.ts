import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';

export type FloatingPosition = { x: number; y: number };

export type FloatingSize = { width: number; height: number };

/** What is remembered between pages and visits; `position` is null until the user moves the panel. */
export type FloatingPlacement = { position: FloatingPosition | null; isMinimized: boolean };

export type FloatingDrag = {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  latest: FloatingPosition | null;
};

export type UseFloatingPanelResult = {
  setElement: (element: HTMLElement | null) => void;
  position: FloatingPosition | null;
  isMinimized: boolean;
  setMinimized: (isMinimized: boolean) => void;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
  onHandleKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};
