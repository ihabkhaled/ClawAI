import { describe, expect, it } from 'vitest';

import { plannedQueriesOf } from '@/utilities/deep-research.utility';

describe('the number of searches the start form announces', () => {
  it('is the typed number when the server takes it', () => {
    expect(plannedQueriesOf('400', 150, 600)).toBe(400);
  });

  it.each(['', 'abc', '2', '601', '10.5'])('is the start default for %j', (typed) => {
    expect(plannedQueriesOf(typed, 150, 600)).toBe(150);
  });
});
