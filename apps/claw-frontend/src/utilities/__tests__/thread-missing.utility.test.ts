import { describe, expect, it } from 'vitest';

import { isThreadMissingError } from '@/utilities/thread-missing.utility';

describe('isThreadMissingError', () => {
  it.each([403, 404])('treats %i as a chat this person cannot open', (status) => {
    expect(isThreadMissingError(Object.assign(new Error('x'), { status }))).toBe(true);
  });

  // A temporary failure must not tell somebody their chat is gone.
  it.each([401, 408, 429, 500, 502, 503])('does not treat %i as missing', (status) => {
    expect(isThreadMissingError(Object.assign(new Error('x'), { status }))).toBe(false);
  });

  it('does not treat a network error or no error as missing', () => {
    expect(isThreadMissingError(new Error('Network Error'))).toBe(false);
    expect(isThreadMissingError(null)).toBe(false);
  });
});
