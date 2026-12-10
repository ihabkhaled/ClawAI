import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { JWT_ALGORITHM } from '@claw/shared-constants';
import { UserRole } from '@claw/shared-types';
import { authenticateAdminRequest } from '../authenticate-admin-request';
import { HttpError } from '../http-error';
import { TEST_JWT_SECRET, signTestAccessToken } from './support/sign-test-token';

describe('authenticateAdminRequest', () => {
  beforeEach(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });

  afterEach(() => {
    delete process.env['JWT_SECRET'];
  });

  it('accepts a valid ADMIN token', () => {
    const token = signTestAccessToken({ role: UserRole.ADMIN, sub: 'admin-1' });
    const admin = authenticateAdminRequest(`Bearer ${token}`);
    expect(admin.id).toBe('admin-1');
    expect(admin.role).toBe(UserRole.ADMIN);
  });

  it('refuses a missing authorization header with 401', () => {
    expect(() => authenticateAdminRequest(undefined)).toThrow(HttpError);
    try {
      authenticateAdminRequest(undefined);
    } catch (error) {
      expect((error as HttpError).statusCode).toBe(401);
    }
  });

  it('refuses a malformed authorization header with 401', () => {
    try {
      authenticateAdminRequest('NotBearer abc');
    } catch (error) {
      expect((error as HttpError).statusCode).toBe(401);
    }
  });

  it('refuses an invalid token with 401', () => {
    try {
      authenticateAdminRequest('Bearer not-a-real-token');
    } catch (error) {
      expect((error as HttpError).statusCode).toBe(401);
    }
  });

  it('refuses a valid token for a non-admin role with 403', () => {
    const token = signTestAccessToken({ role: UserRole.USER });
    try {
      authenticateAdminRequest(`Bearer ${token}`);
      throw new Error('expected authenticateAdminRequest to throw');
    } catch (error) {
      expect((error as HttpError).statusCode).toBe(403);
    }
  });

  it('refuses a token that never expires with 401', () => {
    const { exp: _exp, ...claims } = jwt.decode(
      signTestAccessToken({ role: UserRole.ADMIN }),
    ) as jwt.JwtPayload;
    const forever = jwt.sign(claims, TEST_JWT_SECRET, { algorithm: JWT_ALGORITHM });
    expect(() => authenticateAdminRequest(`Bearer ${forever}`)).toThrow(HttpError);
  });

  it('answers 503 when JWT_SECRET is not configured', () => {
    delete process.env['JWT_SECRET'];
    const token = signTestAccessToken({ role: UserRole.ADMIN });
    try {
      authenticateAdminRequest(`Bearer ${token}`);
      throw new Error('expected authenticateAdminRequest to throw');
    } catch (error) {
      expect((error as HttpError).statusCode).toBe(503);
    }
  });
});
