import { firstValueFrom, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InvalidCredentialsException } from '../../../../common/errors';
import { SessionRefreshActivityInterceptor } from '../session-refresh-activity.interceptor';
import { SignInActivityInterceptor } from '../sign-in-activity.interceptor';

const recordSignIn = vi.fn();
const recordRefresh = vi.fn();
const activity = { recordSignIn, recordRefresh } as never;
const request = {
  body: { email: 'Jane@Example.test' },
  headers: {},
  socket: { remoteAddress: '203.0.113.7' },
};
const context = { switchToHttp: () => ({ getRequest: () => request }) } as never;

describe('SignInActivityInterceptor', () => {
  beforeEach(() => {
    recordSignIn.mockClear();
  });

  it('records a success and passes the answer on', async () => {
    const result = await firstValueFrom(
      new SignInActivityInterceptor(activity).intercept(context, { handle: () => of('answer') }),
    );

    expect(result).toBe('answer');
    expect(recordSignIn).toHaveBeenCalledWith('jane@example.test', true, {}, '203.0.113.7');
  });

  it('records a wrong password and still refuses', async () => {
    const stream = new SignInActivityInterceptor(activity).intercept(context, {
      handle: () => throwError(() => new InvalidCredentialsException()),
    });

    await expect(firstValueFrom(stream)).rejects.toBeInstanceOf(InvalidCredentialsException);
    expect(recordSignIn).toHaveBeenCalledWith('jane@example.test', false, {}, '203.0.113.7');
  });

  it('does not count another error as a wrong password', async () => {
    const stream = new SignInActivityInterceptor(activity).intercept(context, {
      handle: () => throwError(() => new Error('database down')),
    });

    await expect(firstValueFrom(stream)).rejects.toThrow('database down');
    expect(recordSignIn).not.toHaveBeenCalled();
  });
});

describe('SessionRefreshActivityInterceptor', () => {
  it('records the session the new access token belongs to', async () => {
    const answer = { tokens: { accessToken: 'abc' } };

    await firstValueFrom(
      new SessionRefreshActivityInterceptor(activity).intercept(context, {
        handle: () => of(answer),
      }),
    );

    expect(recordRefresh).toHaveBeenCalledWith('abc', {}, '203.0.113.7');
  });

  it('works without the feed being wired', async () => {
    const stream = new SessionRefreshActivityInterceptor().intercept(context, {
      handle: () => of({ tokens: { accessToken: 'abc' } }),
    });

    await expect(firstValueFrom(stream)).resolves.toBeDefined();
  });
});
