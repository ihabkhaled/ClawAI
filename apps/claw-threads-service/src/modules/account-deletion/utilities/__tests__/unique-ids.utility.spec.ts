import { describe, expect, it } from 'vitest';
import { uniqueIds } from '../unique-ids.utility';

describe('uniqueIds', () => {
  it('keeps each id once, in first-seen order', () => {
    expect(uniqueIds(['b', 'a', 'b', 'c', 'a'])).toEqual(['b', 'a', 'c']);
    expect(uniqueIds([])).toEqual([]);
  });
});
