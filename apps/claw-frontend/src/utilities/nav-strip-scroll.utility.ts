import type { NavStripPosition, NavStripTab } from '@/types/mobile-bottom-nav.types';

/** Sub-pixel layout must not read as a half-cut tab. */
const TOLERANCE_PX = 1;

/**
 * Where the bottom bar's strip rests: at its start, or on a tab's leading edge, so no tab
 * is ever half cut there, with the current tab wholly visible.
 *
 * All distances run from the strip's reading-order start, so RTL needs no other rule.
 * `padEnd` is the room to add after the last tab when the browser could not otherwise
 * scroll that far.
 */
export function resolveNavStripPosition(
  tabs: readonly NavStripTab[],
  activeIndex: number,
  viewport: number,
  offset: number,
): NavStripPosition {
  const active = tabs[activeIndex];
  const last = tabs[tabs.length - 1];
  if (!active || !last) {
    return { offset: 0, padEnd: 0 };
  }
  const activeEnd = active.start + active.width;
  const maxOffset = Math.max(0, last.start + last.width - viewport);
  const rests = (at: number): boolean =>
    tabs.some((tab) => Math.abs(tab.start - at) <= TOLERANCE_PX) &&
    active.start >= at - TOLERANCE_PX &&
    activeEnd <= at + viewport + TOLERANCE_PX;

  // A position the person can already see cleanly is left alone.
  let target = offset;
  if (!rests(offset)) {
    const first = tabs.find((tab) => tab.start >= activeEnd - viewport - TOLERANCE_PX);
    target = activeEnd <= viewport ? 0 : Math.min(first?.start ?? active.start, active.start);
  }
  return { offset: target, padEnd: Math.max(0, target - maxOffset) };
}
