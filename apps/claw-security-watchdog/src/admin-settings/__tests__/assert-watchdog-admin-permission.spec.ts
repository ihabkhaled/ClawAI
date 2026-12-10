import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JWT_ALGORITHM,
  USER_JWT_AUDIENCE,
  USER_JWT_ISSUER,
  USER_TOKEN_KIND,
} from '@claw/shared-constants';
import { UserRole } from '@claw/shared-types';

const SECRET = 'test-secret';

describe('assertWatchdogAdminPermission', () => {
  const originalFetch = globalThis.fetch;
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    process.env['JWT_SECRET'] = SECRET;
    process.env['AUTH_SERVICE_URL'] = 'http://auth-service:3000/';
    process.env['INTER_SERVICE_AUTH_TOKEN'] = 'inter-service-token';
    fetchMock.mockReset();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env['JWT_SECRET'];
    delete process.env['AUTH_SERVICE_URL'];
    delete process.env['INTER_SERVICE_AUTH_TOKEN'];
  });

  function signToken(claims: {
    sub: string;
    role: UserRole;
    email?: string;
    sessionId?: string;
  }): string {
    return jwt.sign(
      {
        sub: claims.sub,
        email: claims.email ?? `${claims.sub}@example.com`,
        role: claims.role,
        tokenKind: USER_TOKEN_KIND,
        sessionId: claims.sessionId ?? 'session-1',
      },
      SECRET,
      {
        algorithm: JWT_ALGORITHM,
        audience: USER_JWT_AUDIENCE,
        issuer: USER_JWT_ISSUER,
        expiresIn: '1h',
      },
    );
  }

  it('rejects a missing authorization header with 401', async () => {
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    await expect(assertWatchdogAdminPermission(undefined)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects a malformed authorization header with 401', async () => {
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    await expect(assertWatchdogAdminPermission('NotBearer token')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('rejects an invalid token with 401', async () => {
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    await expect(assertWatchdogAdminPermission('Bearer garbage')).rejects.toMatchObject({
      status: 401,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a token missing tokenKind/sessionId (a different token type signed with the same secret) with 401', async () => {
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    const token = jwt.sign(
      { sub: 'admin-1', email: 'admin-1@example.com', role: UserRole.ADMIN },
      SECRET,
      {
        algorithm: JWT_ALGORITHM,
        audience: USER_JWT_AUDIENCE,
        issuer: USER_JWT_ISSUER,
      },
    );
    await expect(assertWatchdogAdminPermission(`Bearer ${token}`)).rejects.toMatchObject({
      status: 401,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets an ADMIN-role token through without calling auth-service', async () => {
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    const token = signToken({ sub: 'admin-1', role: UserRole.ADMIN });
    const user = await assertWatchdogAdminPermission(`Bearer ${token}`);
    expect(user).toEqual({ id: 'admin-1', role: UserRole.ADMIN, email: 'admin-1@example.com' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('grants access to a non-admin role when entitlements include the permission', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ isAdmin: false, permissions: ['ADMIN_SECURITY_WATCHDOG_MANAGE'] }),
    });
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    const token = signToken({ sub: 'user-1', role: UserRole.USER });
    const user = await assertWatchdogAdminPermission(`Bearer ${token}`);
    expect(user).toEqual({ id: 'user-1', role: UserRole.USER, email: 'user-1@example.com' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(calledUrl)).toBe(
      'http://auth-service:3000/api/v1/internal/users/user-1/entitlements?enforceTrial=false',
    );
    expect((calledInit.headers as Record<string, string>)['Authorization']).toBe(
      'Service inter-service-token',
    );
  });

  it('rejects a non-admin role lacking the permission with 403', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ isAdmin: false, permissions: [] }),
    });
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    const token = signToken({ sub: 'user-1', role: UserRole.USER });
    await expect(assertWatchdogAdminPermission(`Bearer ${token}`)).rejects.toMatchObject({
      status: 403,
      errorCode: 'INSUFFICIENT_PERMISSIONS',
    });
  });

  it('fails closed with 503 when the entitlements lookup errors', async () => {
    fetchMock.mockResolvedValue({ ok: false });
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    const token = signToken({ sub: 'user-1', role: UserRole.USER });
    await expect(assertWatchdogAdminPermission(`Bearer ${token}`)).rejects.toMatchObject({
      status: 503,
      errorCode: 'ENTITLEMENTS_UNAVAILABLE',
    });
  });

  it('fails closed with 503 when fetch itself throws (auth-service unreachable)', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    const { assertWatchdogAdminPermission } =
      await import('../auth/assert-watchdog-admin-permission.js');
    const token = signToken({ sub: 'user-1', role: UserRole.USER });
    await expect(assertWatchdogAdminPermission(`Bearer ${token}`)).rejects.toMatchObject({
      status: 503,
    });
  });
});
