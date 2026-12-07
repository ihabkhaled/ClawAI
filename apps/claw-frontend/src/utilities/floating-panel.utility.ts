import { FLOATING_EDGE_PX } from '@/constants/floating-panel.constants';
import type {
  FloatingPlacement,
  FloatingPosition,
  FloatingSize,
} from '@/types/floating-panel.types';

const START: FloatingPlacement = { position: null, isMinimized: false };

/** Keeps the whole panel on the screen; a panel larger than the screen sticks to the start edge. */
export function clampFloatingPosition(
  position: FloatingPosition,
  size: FloatingSize,
  viewport: FloatingSize,
): FloatingPosition {
  const clamp = (value: number, max: number): number =>
    Math.round(Math.max(FLOATING_EDGE_PX, Math.min(value, max)));
  return {
    x: clamp(position.x, viewport.width - size.width - FLOATING_EDGE_PX),
    y: clamp(position.y, viewport.height - size.height - FLOATING_EDGE_PX),
  };
}

/** Anything unreadable in storage means "never moved". */
export function readFloatingPlacement(key: string): FloatingPlacement {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    if (typeof stored !== 'object' || stored === null) {
      return START;
    }
    const { position, isMinimized } = stored as Partial<FloatingPlacement>;
    const isPoint = Number.isFinite(position?.x) && Number.isFinite(position?.y);
    return { position: isPoint ? (position ?? null) : null, isMinimized: isMinimized === true };
  } catch {
    return START;
  }
}

export function writeFloatingPlacement(key: string, placement: FloatingPlacement): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(placement));
  } catch {
    // Storage can be full or blocked; the panel still moves for this visit.
  }
}
