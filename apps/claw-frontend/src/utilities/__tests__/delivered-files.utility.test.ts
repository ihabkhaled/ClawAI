import { describe, expect, it } from 'vitest';

import { readDeliveredFileIds } from '@/utilities/delivered-files.utility';

describe('readDeliveredFileIds', () => {
  it.each([
    ['a delivered file', { deliveredFileIds: ['a'] }, ['a']],
    ['nothing', null, []],
    ['no key', { fileIds: ['a'] }, []],
    ['a bad value', { deliveredFileIds: [1, 'b'] }, ['b']],
    [
      'an archive reply, shown by its own notice',
      { deliveredFileIds: ['a'], archiveResult: {} },
      [],
    ],
  ])('%s', (_label, metadata, expected) => {
    expect(readDeliveredFileIds(metadata)).toEqual(expected);
  });
});
