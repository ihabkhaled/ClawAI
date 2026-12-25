import { describe, expect, it } from 'vitest';

import { MemoryTextOrigin } from '..';

describe('MemoryTextOrigin', () => {
  it('names the two known origins; unknown is absent or null, not a third value', () => {
    expect(Object.values(MemoryTextOrigin)).toEqual(['OWN', 'OUTSIDE']);
  });
});
