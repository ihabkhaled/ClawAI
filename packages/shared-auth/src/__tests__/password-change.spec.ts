import { vi } from 'vitest';

import { assertNoPendingPasswordChange, pickPasswordChangeRefusalCode } from '../password-change';
import { PasswordChangeRequiredException } from '../password-change-required.exception';
import {
  isPasswordChangeRequiredForUser,
  isPasswordChangeSatisfied,
  resetSessionRevocationClient,
} from '../session-revocation';

const redis = vi.hoisted(() => ({
  exists: vi.fn(),
  on: vi.fn(),
  quit: vi.fn().mockResolvedValue('OK'),
}));

vi.mock('ioredis', () => ({
  default: class {
    exists = redis.exists;
    on = redis.on;
    quit = redis.quit;
  },
}));

describe('forced password change: the markers every service reads (ADR-265)', () => {
  const originalUrl = process.env['REDIS_URL'];

  beforeEach(() => {
    vi.clearAllMocks();
    resetSessionRevocationClient();
    process.env['REDIS_URL'] = 'redis://localhost:6379';
    redis.exists.mockResolvedValue(1);
  });

  afterAll(() => {
    if (originalUrl === undefined) {
      delete process.env['REDIS_URL'];
    } else {
      process.env['REDIS_URL'] = originalUrl;
    }
  });

  it('reads the per-session and per-user keys auth-service writes', async () => {
    await expect(isPasswordChangeSatisfied('s1')).resolves.toBe(true);
    await expect(isPasswordChangeRequiredForUser('u1')).resolves.toBe(true);

    expect(redis.exists).toHaveBeenNthCalledWith(1, 'auth:password-change:satisfied:s1');
    expect(redis.exists).toHaveBeenNthCalledWith(2, 'auth:password-change:required:u1');
  });

  it('answers false when Redis cannot', async () => {
    redis.exists.mockRejectedValue(new Error('down'));

    await expect(isPasswordChangeSatisfied('s1')).resolves.toBe(false);
    await expect(isPasswordChangeRequiredForUser('u1')).resolves.toBe(false);
  });

  it('throws the typed refusal for a pending user and nothing otherwise', async () => {
    await expect(assertNoPendingPasswordChange('u1')).rejects.toBeInstanceOf(
      PasswordChangeRequiredException,
    );

    redis.exists.mockResolvedValue(0);
    await expect(assertNoPendingPasswordChange('u1')).resolves.toBeUndefined();
  });

  it('hands an exception filter this one code and no other', () => {
    expect(pickPasswordChangeRefusalCode({ code: 'PASSWORD_CHANGE_REQUIRED' })).toBe(
      'PASSWORD_CHANGE_REQUIRED',
    );
    expect(pickPasswordChangeRefusalCode({ code: 'token_class_denied' })).toBeUndefined();
    expect(pickPasswordChangeRefusalCode({})).toBeUndefined();
  });
});
