import { describe, expect, it } from 'vitest';

import { readPriceCap, readText, readTextList } from '../message-created-fields.utility';

describe('fields of a message.created event', () => {
  it('reads a stamp only when it is text', () => {
    expect(readText('2026-12-23T10:00:00Z')).toBe('2026-12-23T10:00:00Z');
    expect(readText('')).toBeUndefined();
    expect(readText(5)).toBeUndefined();
  });

  it('keeps only the text items of a list', () => {
    expect(readTextList(['a', 1, 'b'])).toEqual(['a', 'b']);
    expect(readTextList('a')).toEqual([]);
  });

  it('treats anything but a non-negative number as no price limit', () => {
    expect(readPriceCap(0)).toBe(0);
    expect(readPriceCap(1.5)).toBe(1.5);
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY, '2', undefined]) {
      expect(readPriceCap(value)).toBeNull();
    }
  });
});
