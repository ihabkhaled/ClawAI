'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';

import {
  FLOATING_DRAG_THRESHOLD_PX,
  FLOATING_HANDLE_SELECTOR,
  FLOATING_KEY_STEPS,
  FLOATING_NO_DRAG_SELECTOR,
} from '@/constants/floating-panel.constants';
import type {
  FloatingDrag,
  FloatingPlacement,
  FloatingPosition,
  FloatingSize,
  UseFloatingPanelResult,
} from '@/types/floating-panel.types';
import {
  clampFloatingPosition,
  readFloatingPlacement,
  writeFloatingPlacement,
} from '@/utilities/floating-panel.utility';

const viewport = (): FloatingSize => ({ width: window.innerWidth, height: window.innerHeight });

/**
 * A panel the user can drag anywhere (by its body or a handle, or by arrow keys on the handle) and
 * shrink. The place and the size are remembered; the shown place is always inside the screen.
 */
export function useFloatingPanel(storageKey: string): UseFloatingPanelResult {
  const [placement, setPlacement] = useState<FloatingPlacement>(() =>
    readFloatingPlacement(storageKey),
  );
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<FloatingSize>({ width: 0, height: 0 });
  const [, setViewportChange] = useState(0);
  const drag = useRef<FloatingDrag | null>(null);
  const hasDragged = useRef(false);
  const stopListening = useRef<() => void>(() => undefined);

  const save = useCallback(
    (change: Partial<FloatingPlacement>) => {
      setPlacement((current) => {
        const next = { ...current, ...change };
        writeFloatingPlacement(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  // The panel changes size (shrunk, progress, an error) and the screen rotates: measure again.
  useEffect(() => {
    if (element === null) {
      return undefined;
    }
    const measure = (): void => {
      const { width, height } = element.getBoundingClientRect();
      setSize({ width, height });
    };
    const rotate = (): void => setViewportChange((count) => count + 1);
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    window.addEventListener('resize', rotate);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', rotate);
    };
  }, [element]);

  useEffect(() => () => stopListening.current(), []);

  const place = (position: FloatingPosition): FloatingPosition =>
    clampFloatingPosition(position, size, viewport());

  const onPointerDown = (event: PointerEvent<HTMLElement>): void => {
    hasDragged.current = false;
    const target = event.target as Element;
    // React bubbles events out of portals (the confirm dialog): only real children count.
    if (event.button !== 0 || element === null || !element.contains(target)) {
      return;
    }
    if (
      target.closest(FLOATING_HANDLE_SELECTOR) === null &&
      target.closest(FLOATING_NO_DRAG_SELECTOR) !== null
    ) {
      return;
    }
    const rect = element.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      latest: null,
    };
    // Listened on the window: a fast finger leaves a small panel before it has moved.
    const move = (next: globalThis.PointerEvent): void => {
      const current = drag.current;
      if (current === null || next.pointerId !== current.pointerId) {
        return;
      }
      const dx = next.clientX - current.startX;
      const dy = next.clientY - current.startY;
      if (current.latest === null && Math.hypot(dx, dy) < FLOATING_DRAG_THRESHOLD_PX) {
        return;
      }
      hasDragged.current = true;
      current.latest = place({ x: current.originX + dx, y: current.originY + dy });
      setPlacement((previous) => ({ ...previous, position: current.latest }));
    };
    const end = (next: globalThis.PointerEvent): void => {
      const current = drag.current;
      if (current === null || next.pointerId !== current.pointerId) {
        return;
      }
      stopListening.current();
      drag.current = null;
      if (current.latest !== null) {
        save({ position: current.latest });
      }
    };
    stopListening.current();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    stopListening.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  };

  return {
    setElement,
    position: placement.position === null ? null : place(placement.position),
    isMinimized: placement.isMinimized,
    setMinimized: (isMinimized) => save({ isMinimized }),
    onPointerDown,
    // The click that ends a drag must not open the link or the bubble.
    onClickCapture: (event: MouseEvent<HTMLElement>) => {
      if (hasDragged.current) {
        hasDragged.current = false;
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onHandleKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const step = FLOATING_KEY_STEPS[event.key];
      if (step === undefined || element === null) {
        return;
      }
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const from = placement.position ?? { x: rect.left, y: rect.top };
      save({ position: place({ x: from.x + step.x, y: from.y + step.y }) });
    },
  };
}
