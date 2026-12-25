import { describe, expect, it } from 'vitest';

import { getParallelColClass } from '@/utilities/parallel.utility';

describe('getParallelColClass', () => {
  // Two lanes side by side on a phone squeezed their video cards to one letter per line.
  it.each([2, 3, 5])('puts %d Compare lanes one under another on a phone', (count) => {
    expect(getParallelColClass(count).split(' ')[0]).toBe('grid-cols-1');
  });
});
