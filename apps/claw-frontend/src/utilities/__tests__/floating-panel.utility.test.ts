import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clampFloatingPosition,
  readFloatingPlacement,
  writeFloatingPlacement,
} from '@/utilities/floating-panel.utility';

const KEY = 'panel';
const START = { position: null, isMinimized: false };

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('clampFloatingPosition', () => {
  const viewport = { width: 360, height: 780 };

  it('keeps the whole panel on the screen', () => {
    const size = { width: 100, height: 50 };
    expect(clampFloatingPosition({ x: 900, y: -20 }, size, viewport)).toEqual({ x: 252, y: 8 });
  });

  it('pins a panel larger than the screen to the start edge', () => {
    const size = { width: 500, height: 900 };
    expect(clampFloatingPosition({ x: 40, y: 40 }, size, viewport)).toEqual({ x: 8, y: 8 });
  });
});

describe('the remembered placement', () => {
  it('reads back what was written', () => {
    const placement = { position: { x: 12, y: 34 }, isMinimized: true };
    writeFloatingPlacement(KEY, placement);
    expect(readFloatingPlacement(KEY)).toEqual(placement);
  });

  it.each(['not json', 'null', '7', '{"position":{"x":"1","y":2},"isMinimized":"yes"}'])(
    'treats %s as never moved',
    (stored) => {
      window.localStorage.setItem(KEY, stored);
      expect(readFloatingPlacement(KEY)).toEqual(START);
    },
  );

  it('works without storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readFloatingPlacement(KEY)).toEqual(START);
    expect(() => writeFloatingPlacement(KEY, START)).not.toThrow();
  });
});
