import { erasedUserId } from '../erased-user.utility';

describe('erasedUserId', () => {
  it('is stable for the same deletion, so every round writes the same value', () => {
    expect(erasedUserId('event-1', 'user-1')).toBe(erasedUserId('event-1', 'user-1'));
  });

  it('differs per user and per event', () => {
    expect(erasedUserId('event-1', 'user-1')).not.toBe(erasedUserId('event-1', 'user-2'));
    expect(erasedUserId('event-1', 'user-1')).not.toBe(erasedUserId('event-2', 'user-1'));
  });

  it('carries the erasure prefix the invoice trigger checks and never the user id', () => {
    const value = erasedUserId('event-1', 'user-secret-id');

    expect(value).toMatch(/^erased:[0-9a-f]{32}$/);
    expect(value).not.toContain('user-secret-id');
  });
});
