import { describe, expect, it } from 'vitest';

import { isUniqueViolationOn } from '../unique-violation.utility';

describe('isUniqueViolationOn', () => {
  it.each([
    [{ sqlState: '23505', constraint: 'users_email_key' }, true],
    // A commit failure wraps the database's own error.
    [{ cause: { sqlState: '23505', constraint: 'users_email_key' } }, true],
    [{ sqlState: '23505', constraint: 'users_username_key' }, false],
    // An unreadable constraint is not claimed: "address taken" must be proven.
    [{ sqlState: '23505' }, false],
    [{ sqlState: '23503', constraint: 'users_email_key' }, false],
    [new Error('boom'), false],
    [null, false],
    ['23505', false],
  ])('%j on email -> %s', (error, expected) => {
    expect(isUniqueViolationOn(error, 'email')).toBe(expected);
  });
});
