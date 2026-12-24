import { describe, expect, it } from 'vitest';

import { splitSettledPrompt } from '../settled-usage-slices.utility';

describe('splitSettledPrompt', () => {
  it('keeps the whole prompt fresh when no cache figure is reported', () => {
    expect(splitSettledPrompt({ inputTokens: 1000 })).toEqual({
      freshTokens: 1000,
      cachedTokens: 0,
      cacheWriteTokens: 0,
    });
  });

  it('splits the prompt into disjoint fresh, read and write slices', () => {
    const slices = splitSettledPrompt({
      inputTokens: 1000,
      cachedTokens: 600,
      cacheWriteTokens: 150,
    });
    expect(slices).toEqual({ freshTokens: 250, cachedTokens: 600, cacheWriteTokens: 150 });
    expect(slices.freshTokens + slices.cachedTokens + slices.cacheWriteTokens).toBe(1000);
  });

  it('clamps a malformed report so no slice is negative and the sum never passes the prompt', () => {
    const slices = splitSettledPrompt({
      inputTokens: 100,
      cachedTokens: 900,
      cacheWriteTokens: 50,
    });
    expect(slices).toEqual({ freshTokens: 0, cachedTokens: 100, cacheWriteTokens: 0 });
  });
});
