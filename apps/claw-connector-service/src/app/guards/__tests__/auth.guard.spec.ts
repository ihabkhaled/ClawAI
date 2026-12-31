import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { type Reflector } from '@nestjs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyAccessToken } from '@common/utilities';

import { AuthGuard } from '../auth.guard';

vi.mock('@common/utilities', () => ({ verifyAccessToken: vi.fn() }));
vi.mock('../../config/app.config', () => ({
  AppConfig: { get: () => ({ JWT_SECRET: 'test' }) },
}));

describe('AuthGuard', () => {
  let isPublic = false;
  const guard = new AuthGuard({ getAllAndOverride: () => isPublic } as unknown as Reflector);
  const run = (authorization?: string) => {
    const request: { headers: Record<string, string | undefined>; user?: unknown } = {
      headers: { authorization },
    };
    const context = {
      getHandler: () => null,
      getClass: () => null,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { allowed: guard.canActivate(context), request };
  };

  beforeEach(() => {
    isPublic = false;
    vi.mocked(verifyAccessToken).mockReset();
  });

  it('lets a public route through without a header', () => {
    isPublic = true;
    expect(run().allowed).toBe(true);
  });

  it('puts the token’s user on the request', () => {
    vi.mocked(verifyAccessToken).mockReturnValue({ sub: 'u1', email: 'e', role: 'ADMIN' } as never);

    const { allowed, request } = run('Bearer abc');

    expect(allowed).toBe(true);
    expect(request.user).toEqual({ id: 'u1', email: 'e', role: 'ADMIN' });
    expect(verifyAccessToken).toHaveBeenCalledWith('abc', 'test');
  });

  it.each([
    [undefined, 'Missing authorization header'],
    ['Basic abc', 'Invalid authorization header format'],
    ['Bearer', 'Invalid authorization header format'],
    ['Bearer ', 'Missing token'],
  ])('refuses %s', (header, message) => {
    expect(() => run(header)).toThrow(message);
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('refuses a token that does not verify', () => {
    vi.mocked(verifyAccessToken).mockImplementation(() => {
      throw new Error('bad');
    });
    expect(() => run('Bearer abc')).toThrow(UnauthorizedException);
  });
});
