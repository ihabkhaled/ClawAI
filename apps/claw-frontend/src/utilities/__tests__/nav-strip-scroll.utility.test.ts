import { describe, expect, it } from 'vitest';

import { resolveNavStripPosition } from '@/utilities/nav-strip-scroll.utility';

/** Ten 80px tabs in a 262px strip: the phone the bug was found on. */
const TABS = Array.from({ length: 10 }, (_, index) => ({ start: index * 80, width: 80 }));
const VIEWPORT = 262;

describe('where the bottom bar strip rests', () => {
  it('stays at its start when no tab is current', () => {
    expect(resolveNavStripPosition(TABS, -1, VIEWPORT, 0)).toEqual({ offset: 0, padEnd: 0 });
    expect(resolveNavStripPosition(TABS, -1, VIEWPORT, 137)).toEqual({ offset: 0, padEnd: 0 });
  });

  it('stays at its start when the current tab already fits there', () => {
    expect(resolveNavStripPosition(TABS, 2, VIEWPORT, 0)).toEqual({ offset: 0, padEnd: 0 });
  });

  it.each([3, 4, 5, 6])('starts on a whole tab with tab %i wholly visible', (index) => {
    const { offset, padEnd } = resolveNavStripPosition(TABS, index, VIEWPORT, 0);

    expect(offset % 80).toBe(0);
    expect(offset).toBeLessThanOrEqual(index * 80);
    expect((index + 1) * 80).toBeLessThanOrEqual(offset + VIEWPORT);
    expect(padEnd).toBe(0);
  });

  it('adds room after the last tab rather than leave a tab half cut', () => {
    // The browser alone stops at 800 - 262 = 538, inside the seventh tab.
    expect(resolveNavStripPosition(TABS, 9, VIEWPORT, 0)).toEqual({ offset: 560, padEnd: 22 });
  });

  it('leaves a clean position that already shows the current tab', () => {
    expect(resolveNavStripPosition(TABS, 4, VIEWPORT, 320)).toEqual({ offset: 320, padEnd: 0 });
  });

  it('gives a tab wider than the strip its own leading edge', () => {
    expect(resolveNavStripPosition(TABS, 3, 60, 0).offset).toBe(240);
  });

  it('does nothing for an empty strip', () => {
    expect(resolveNavStripPosition([], -1, VIEWPORT, 0)).toEqual({ offset: 0, padEnd: 0 });
  });
});
