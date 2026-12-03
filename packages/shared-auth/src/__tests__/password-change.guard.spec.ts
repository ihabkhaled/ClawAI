import { vi } from 'vitest';
import { ForbiddenException, type HttpException, UnauthorizedException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { type UserAccessTokenPayload, UserRole } from '@claw/shared-types';
import { verifyAccessToken, verifyUserAccessToken } from '@claw/shared-utilities';

import { IS_PUBLIC_KEY } from '../decorators';
import { PASSWORD_CHANGE_ALLOWED_KEY } from '../password-change.constants';
import { PasswordChangeRequiredException } from '../password-change-required.exception';
import {
  isPasswordChangeRequiredForUser,
  isPasswordChangeSatisfied,
  isSessionRevoked,
} from '../session-revocation';
import { SessionRevocationGuard } from '../session-revocation.guard';

vi.mock('@claw/shared-utilities', () => ({
  verifyUserAccessToken: vi.fn(),
  verifyAccessToken: vi.fn(),
}));
vi.mock('../session-revocation', () => ({
  isSessionRevoked: vi.fn(),
  isPasswordChangeSatisfied: vi.fn(),
  isPasswordChangeRequiredForUser: vi.fn(),
}));

const flagged: UserAccessTokenPayload = {
  sub: 'user-1',
  email: 'user@example.com',
  role: UserRole.ADMIN,
  tokenKind: 'user',
  sessionId: 'session-1',
  mustChangePassword: true,
};

type Setup = {
  headers?: Record<string, string>;
  query?: Record<string, unknown>;
  isPublic?: boolean;
  allowed?: boolean;
};

function run(setup: Setup = {}): Promise<boolean> {
  const request = {
    headers: setup.headers ?? { authorization: 'Bearer access-token' },
    query: setup.query ?? {},
  };
  const reflector = {
    getAllAndOverride: vi.fn((key: string) => {
      if (key === IS_PUBLIC_KEY) return setup.isPublic ?? false;
      return key === PASSWORD_CHANGE_ALLOWED_KEY ? (setup.allowed ?? false) : false;
    }),
  } as unknown as Reflector;
  const context = {
    getClass: vi.fn(),
    getHandler: vi.fn(),
    switchToHttp: vi.fn().mockReturnValue({ getRequest: vi.fn().mockReturnValue(request) }),
  } as unknown as Parameters<SessionRevocationGuard['canActivate']>[0];
  return new SessionRevocationGuard(reflector).canActivate(context);
}

describe('SessionRevocationGuard: forced password change (ADR-265)', () => {
  const originalSecret = process.env['JWT_SECRET'];

  beforeEach(() => {
    vi.clearAllMocks();
    process.env['JWT_SECRET'] = 'test-secret-key-that-is-long-enough';
    vi.mocked(verifyUserAccessToken).mockReturnValue(flagged);
    vi.mocked(isSessionRevoked).mockResolvedValue(false);
    vi.mocked(isPasswordChangeSatisfied).mockResolvedValue(false);
    vi.mocked(isPasswordChangeRequiredForUser).mockResolvedValue(false);
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env['JWT_SECRET'];
    } else {
      process.env['JWT_SECRET'] = originalSecret;
    }
  });

  it('refuses a flagged token with one typed 403, an administrator included', async () => {
    const error: unknown = await run().catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(PasswordChangeRequiredException);
    expect((error as HttpException).getStatus()).toBe(403);
    expect((error as HttpException).getResponse()).toMatchObject({
      statusCode: 403,
      code: 'PASSWORD_CHANGE_REQUIRED',
      errorCode: 'PASSWORD_CHANGE_REQUIRED',
    });
    // Auth-service counts a plain ForbiddenException as a probe and can suspend the account.
    expect(error).not.toBeInstanceOf(ForbiddenException);
  });

  it('lets a flagged token reach a route that opted in', async () => {
    await expect(run({ allowed: true })).resolves.toBe(true);
  });

  it('lets a public route through untouched', async () => {
    await expect(run({ isPublic: true })).resolves.toBe(true);
    expect(isSessionRevoked).not.toHaveBeenCalled();
  });

  it('lets the same token through once this session changed its password', async () => {
    vi.mocked(isPasswordChangeSatisfied).mockResolvedValue(true);

    await expect(run()).resolves.toBe(true);
    expect(isPasswordChangeSatisfied).toHaveBeenCalledWith('session-1');
  });

  it('asks nothing more of a token without the claim', async () => {
    vi.mocked(verifyUserAccessToken).mockReturnValue({ ...flagged, mustChangePassword: undefined });

    await expect(run()).resolves.toBe(true);
    expect(isPasswordChangeSatisfied).not.toHaveBeenCalled();
  });

  it('still answers 401 for a revoked session', async () => {
    vi.mocked(isSessionRevoked).mockResolvedValue(true);

    await expect(run()).rejects.toThrow(UnauthorizedException);
  });

  it('refuses a flagged token sent as ?token= instead of a header', async () => {
    await expect(run({ headers: {}, query: { token: 'access-token' } })).rejects.toThrow(
      PasswordChangeRequiredException,
    );
  });

  it('refuses a revoked session sent as ?token=', async () => {
    vi.mocked(isSessionRevoked).mockResolvedValue(true);

    await expect(run({ headers: {}, query: { token: 'access-token' } })).rejects.toThrow(
      UnauthorizedException,
    );
  });

  // The query-token AuthGuards fall back to ?token= for a header they cannot use.
  it('reads ?token= behind a malformed Authorization header', async () => {
    await expect(
      run({ headers: { authorization: 'Bearer a b' }, query: { token: 'access-token' } }),
    ).rejects.toThrow(PasswordChangeRequiredException);
    expect(verifyUserAccessToken).toHaveBeenCalledWith('access-token', expect.any(String));
  });

  it('ignores a repeated ?token= the AuthGuard would ignore too', async () => {
    await expect(run({ headers: {}, query: { token: ['a', 'b'] } })).resolves.toBe(true);
  });

  describe('a signed token that is not a user token (a device credential)', () => {
    beforeEach(() => {
      vi.mocked(verifyUserAccessToken).mockImplementation(() => {
        throw new Error('not a user access token');
      });
      vi.mocked(verifyAccessToken).mockReturnValue({ sub: 'user-1' });
    });

    it('is refused while its user must change their password', async () => {
      vi.mocked(isPasswordChangeRequiredForUser).mockResolvedValue(true);

      await expect(run()).rejects.toThrow(PasswordChangeRequiredException);
      expect(isPasswordChangeRequiredForUser).toHaveBeenCalledWith('user-1');
    });

    it('passes when nothing is pending', async () => {
      await expect(run()).resolves.toBe(true);
    });

    it('passes a token whose signature does not verify (the AuthGuard decided it)', async () => {
      vi.mocked(verifyAccessToken).mockImplementation(() => {
        throw new Error('invalid signature');
      });

      await expect(run()).resolves.toBe(true);
      expect(isPasswordChangeRequiredForUser).not.toHaveBeenCalled();
    });
  });
});
