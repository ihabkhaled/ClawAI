import type { FloatingPosition } from '@/types/floating-panel.types';

export const HIGHLIGHT_WIDGET_STORAGE_KEY = 'claw-highlight-upload-widget';

/** A finger or mouse that moved less than this is a press, not a drag. */
export const FLOATING_DRAG_THRESHOLD_PX = 6;
export const FLOATING_EDGE_PX = 8;
const KEY_STEP_PX = 16;

export const FLOATING_KEY_STEPS: Readonly<Record<string, FloatingPosition>> = {
  ArrowLeft: { x: -KEY_STEP_PX, y: 0 },
  ArrowRight: { x: KEY_STEP_PX, y: 0 },
  ArrowUp: { x: 0, y: -KEY_STEP_PX },
  ArrowDown: { x: 0, y: KEY_STEP_PX },
};

/** A press on one of these does its own job; the drag handle is the exception. */
export const FLOATING_NO_DRAG_SELECTOR = 'button, input, select, textarea';
export const FLOATING_HANDLE_SELECTOR = '[data-drag-handle]';
