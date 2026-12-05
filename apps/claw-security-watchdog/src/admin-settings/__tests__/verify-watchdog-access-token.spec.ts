import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { UserRole } from '@claw/shared-types';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token.js';
import {
  verifyWatchdogAccessToken,
  WatchdogTokenInvalidError,
} from '../auth/verify-watchdog-access-token.js';

describe('verifyWatchdogAccessToken', () => {
  it('returns the identity for a valid token', () => {
    const token = signTestAccessToken({
      sub: 'user-1',
      role: UserRole.USER,
      email: 'a@example.com',
    });
    const user = verifyWatchdogAccessToken(token, TEST_JWT_SECRET);
    expect(user).toEqual({ id: 'user-1', role: UserRole.USER, email: 'a@example.com' });
  });

  it('verifies an admin token the same way', () => {
    const token = signTestAccessToken({ sub: 'user-1', role: UserRole.ADMIN });
    const user = verifyWatchdogAccessToken(token, TEST_JWT_SECRET);
    expect(user).toEqual({ id: 'user-1', role: UserRole.ADMIN, email: 'admin@example.com' });
  });

  it('throws WatchdogTokenInvalidError for a bad signature', () => {
    const token = jwt.sign({ sub: 'user-1', role: UserRole.USER }, 'wrong-secret');
    expect(() => verifyWatchdogAccessToken(token, TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
  });

  it('throws WatchdogTokenInvalidError for an expired token', () => {
    const token = jwt.sign(
      {
        sub: 'user-1',
        email: 'a@example.com',
        role: UserRole.USER,
        tokenKind: 'access',
        sessionId: 's1',
      },
      TEST_JWT_SECRET,
      { expiresIn: -10 },
    );
    expect(() => verifyWatchdogAccessToken(token, TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
  });

  it('throws WatchdogTokenInvalidError for a malformed token', () => {
    expect(() => verifyWatchdogAccessToken('not-a-jwt', TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
  });

  it('throws WatchdogTokenInvalidError when sub or role claims are missing', () => {
    const noSub = jwt.sign({ email: 'a@example.com', role: UserRole.USER }, TEST_JWT_SECRET);
    const noRole = jwt.sign({ sub: 'user-1', email: 'a@example.com' }, TEST_JWT_SECRET);
    expect(() => verifyWatchdogAccessToken(noSub, TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
    expect(() => verifyWatchdogAccessToken(noRole, TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
  });

  it('throws WatchdogTokenInvalidError for a token signed for a different audience/issuer', () => {
    const token = jwt.sign(
      {
        sub: 'user-1',
        email: 'a@example.com',
        role: UserRole.ADMIN,
        tokenKind: 'access',
        sessionId: 's1',
      },
      TEST_JWT_SECRET,
      { audience: 'some-other-audience', issuer: 'some-other-issuer' },
    );
    expect(() => verifyWatchdogAccessToken(token, TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
  });

  it('throws WatchdogTokenInvalidError for a token missing tokenKind/sessionId (a different token type signed with the same secret)', () => {
    const token = jwt.sign(
      { sub: 'user-1', email: 'a@example.com', role: UserRole.ADMIN },
      TEST_JWT_SECRET,
    );
    expect(() => verifyWatchdogAccessToken(token, TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
  });

  it('throws WatchdogTokenInvalidError for a role outside the closed UserRole set', () => {
    const token = jwt.sign(
      {
        sub: 'user-1',
        email: 'a@example.com',
        role: 'SUPERADMIN',
        tokenKind: 'access',
        sessionId: 's1',
      },
      TEST_JWT_SECRET,
    );
    expect(() => verifyWatchdogAccessToken(token, TEST_JWT_SECRET)).toThrow(
      WatchdogTokenInvalidError,
    );
  });
});
