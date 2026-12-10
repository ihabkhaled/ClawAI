import { type INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { type Mock, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import { InvalidRefreshTokenException } from '../../../../common/errors';
import { AbuseSignalService } from '../../../abuse-defense/services/abuse-signal.service';
import { AuthRateLimitService } from '../../services/auth-rate-limit.service';
import { AuthService } from '../../services/auth.service';
import { EmailChangeService } from '../../services/email-change.service';
import { EmailVerificationService } from '../../services/email-verification.service';
import { PasswordResetService } from '../../services/password-reset.service';
import { VscodeAuthorizationService } from '../../services/vscode-authorization.service';
import { AuthController } from '../auth.controller';
import { VscodeAuthorizationController } from '../vscode-authorization.controller';
import { WebSessionController } from '../web-session.controller';

/**
 * The browser keeps the refresh token in an HttpOnly cookie; every other client
 * keeps the body shape it always had. Driven through real HTTP, because the
 * whole difference between the two is in the request headers.
 */

const ORIGIN = 'https://claw.local';
const COOKIE = '__Secure-claw_refresh';
const OLD_TOKEN = 'old-refresh-value';
const NEW_TOKEN = 'new-refresh-value';

function tokenPair(refreshToken: string) {
  return {
    accessToken: 'access-value',
    refreshToken,
    expiresIn: 900,
    refreshExpiresIn: 604_800,
    tokenType: 'Bearer',
  };
}

/** What a browser sends on a same-origin POST from our own page. */
const PAGE_HEADERS = {
  'Content-Type': 'application/json',
  Origin: ORIGIN,
  'Sec-Fetch-Site': 'same-origin',
  'X-Claw-Web-Session': '1',
};

describe('web session over HTTP', () => {
  let app: INestApplication;
  let base: string;
  let auth: {
    login: Mock;
    refresh: Mock;
    refreshWebSession: Mock;
    logoutWebSession: Mock;
  };
  let vscode: { exchange: Mock };
  let originalOrigins: string | undefined;

  beforeAll(() => {
    originalOrigins = process.env['CORS_ORIGINS'];
    process.env['CORS_ORIGINS'] = ORIGIN;
  });

  afterAll(() => {
    if (originalOrigins === undefined) {
      delete process.env['CORS_ORIGINS'];
    } else {
      process.env['CORS_ORIGINS'] = originalOrigins;
    }
  });

  beforeEach(async () => {
    auth = {
      login: vi.fn().mockResolvedValue({ tokens: tokenPair(NEW_TOKEN), user: { id: 'user-1' } }),
      refresh: vi.fn().mockResolvedValue({ tokens: tokenPair(NEW_TOKEN) }),
      refreshWebSession: vi
        .fn()
        .mockResolvedValue({ tokens: tokenPair(NEW_TOKEN), persistent: true }),
      logoutWebSession: vi.fn().mockResolvedValue(undefined),
    };
    vscode = {
      exchange: vi.fn().mockResolvedValue({ tokens: tokenPair(NEW_TOKEN), accountId: 'user-1' }),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController, WebSessionController, VscodeAuthorizationController],
      providers: [
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        { provide: AuthService, useValue: auth },
        { provide: VscodeAuthorizationService, useValue: vscode },
        { provide: PasswordResetService, useValue: {} },
        { provide: EmailVerificationService, useValue: {} },
        { provide: EmailChangeService, useValue: {} },
        {
          provide: AuthRateLimitService,
          useValue: {
            consume: vi.fn().mockResolvedValue({ allowed: true }),
            refundsOnSuccess: vi.fn().mockReturnValue(false),
          },
        },
        { provide: RabbitMQService, useValue: { publish: vi.fn() } },
        { provide: AbuseSignalService, useValue: { record: vi.fn() } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    base = `${await app.getUrl()}/api/v1/auth`;
  });

  afterEach(async () => {
    await app.close();
  });

  function post(path: string, headers: Record<string, string>, body?: unknown): Promise<Response> {
    return fetch(`${base}${path}`, {
      method: 'POST',
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  const credentials = { email: 'user@example.com', password: 'whatever-pass', clientKind: 'WEB' };

  describe('sign-in from a web page', () => {
    it('puts the refresh token in an HttpOnly cookie and keeps it out of the body', async () => {
      const response = await post('/login', PAGE_HEADERS, credentials);

      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toContain(NEW_TOKEN);
      expect(JSON.parse(text)).toMatchObject({ tokens: { accessToken: 'access-value' } });
      const cookie = response.headers.get('set-cookie') ?? '';
      expect(cookie).toContain(`${COOKIE}=${NEW_TOKEN}`);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Strict');
      expect(cookie).toContain('Path=/api/v1/auth/web-session');
      expect(cookie).toContain('Max-Age=604800');
      expect(cookie).not.toContain('Domain=');
    });

    it('without "Remember me" the cookie ends with the browser session', async () => {
      const response = await post('/login', PAGE_HEADERS, { ...credentials, rememberMe: false });

      const cookie = response.headers.get('set-cookie') ?? '';
      expect(cookie).toContain(`${COOKIE}=${NEW_TOKEN}`);
      expect(cookie).not.toContain('Max-Age');
      expect(cookie).not.toContain('Expires');
    });

    it.each([
      ['without the web header', { 'Content-Type': 'application/json', Origin: ORIGIN }],
      ['from another origin', { ...PAGE_HEADERS, Origin: 'https://evil.example' }],
      ['marked cross-site', { ...PAGE_HEADERS, 'Sec-Fetch-Site': 'cross-site' }],
    ])('is refused %s, before any session exists', async (_label, headers) => {
      const response = await post('/login', headers, credentials);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'WEB_SESSION_REQUEST_REFUSED' });
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(auth.login).not.toHaveBeenCalled();
    });
  });

  describe('other clients keep the body shape', () => {
    const apiHeaders = { 'Content-Type': 'application/json' };

    it('login returns both tokens and sets no cookie', async () => {
      const response = await post('/login', apiHeaders, { ...credentials, clientKind: 'CLI' });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ tokens: tokenPair(NEW_TOKEN) });
      expect(response.headers.get('set-cookie')).toBeNull();
    });

    it('refresh takes the token in the body and returns the new pair', async () => {
      const response = await post('/refresh', apiHeaders, { refreshToken: OLD_TOKEN });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ tokens: tokenPair(NEW_TOKEN) });
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(auth.refresh).toHaveBeenCalledWith(OLD_TOKEN);
    });

    it('a desktop fetch that only says Sec-Fetch-Site: none is not a web page', async () => {
      const response = await post(
        '/refresh',
        { ...apiHeaders, 'Sec-Fetch-Site': 'none' },
        { refreshToken: OLD_TOKEN },
      );

      expect(response.status).toBe(200);
    });

    it('VS Code exchange returns both tokens', async () => {
      const response = await post('/vscode/authorize/exchange', apiHeaders, {
        code: 'c'.repeat(43),
        codeVerifier: 'v'.repeat(43),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ tokens: tokenPair(NEW_TOKEN) });
    });
  });

  describe('a web page cannot use the body-token routes', () => {
    it.each([
      ['an Origin header', { 'Content-Type': 'application/json', Origin: ORIGIN }],
      [
        'a same-origin fetch marker',
        { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' },
      ],
      ['an opaque origin', { 'Content-Type': 'application/json', Origin: 'null' }],
      ['our own web header', PAGE_HEADERS],
    ])('refresh with %s is refused and nothing is rotated', async (_label, headers) => {
      const response = await post('/refresh', headers, { refreshToken: OLD_TOKEN });

      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain(NEW_TOKEN);
      expect(auth.refresh).not.toHaveBeenCalled();
    });

    it('VS Code exchange from a page is refused and the code is not spent', async () => {
      const response = await post('/vscode/authorize/exchange', PAGE_HEADERS, {
        code: 'c'.repeat(43),
        codeVerifier: 'v'.repeat(43),
      });

      expect(response.status).toBe(403);
      expect(vscode.exchange).not.toHaveBeenCalled();
    });
  });

  describe('POST web-session/refresh', () => {
    const withCookie = { ...PAGE_HEADERS, Cookie: `other=1; ${COOKIE}=${OLD_TOKEN}` };

    it('rotates the cookie and returns only the access token', async () => {
      const response = await post('/web-session/refresh', withCookie);

      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toContain(NEW_TOKEN);
      expect(JSON.parse(text)).toEqual({
        tokens: {
          accessToken: 'access-value',
          expiresIn: 900,
          refreshExpiresIn: 604_800,
          tokenType: 'Bearer',
        },
      });
      expect(auth.refreshWebSession).toHaveBeenCalledWith(OLD_TOKEN);
      expect(response.headers.get('set-cookie')).toContain(`${COOKIE}=${NEW_TOKEN}`);
    });

    it('a session that is not remembered keeps a browser-session cookie', async () => {
      auth.refreshWebSession.mockResolvedValue({
        tokens: tokenPair(NEW_TOKEN),
        persistent: false,
      });

      const response = await post('/web-session/refresh', withCookie);

      expect(response.headers.get('set-cookie')).not.toContain('Max-Age');
    });

    it('ignores a token sent in the body: the cookie is the only credential', async () => {
      auth.refreshWebSession.mockRejectedValue(new InvalidRefreshTokenException());

      const response = await post('/web-session/refresh', PAGE_HEADERS, {
        refreshToken: OLD_TOKEN,
      });

      expect(response.status).toBe(401);
      expect(auth.refreshWebSession).toHaveBeenCalledWith(null);
    });

    it('a refused token answers 401 and sets nothing', async () => {
      auth.refreshWebSession.mockRejectedValue(new InvalidRefreshTokenException());

      const response = await post('/web-session/refresh', withCookie);

      expect(response.status).toBe(401);
      expect(response.headers.get('set-cookie')).toBeNull();
    });

    it.each([
      ['a form post without the web header', { Origin: ORIGIN }],
      ['another origin', { ...PAGE_HEADERS, Origin: 'https://evil.example' }],
      ['a sibling subdomain', { ...PAGE_HEADERS, Origin: 'https://evil.claw.local' }],
      ['an opaque origin', { ...PAGE_HEADERS, Origin: 'null' }],
      ['no Origin at all', { 'X-Claw-Web-Session': '1' }],
      ['a cross-site fetch', { ...PAGE_HEADERS, 'Sec-Fetch-Site': 'cross-site' }],
    ])('refuses CSRF: %s', async (_label, headers) => {
      const response = await post('/web-session/refresh', {
        ...headers,
        Cookie: `${COOKIE}=${OLD_TOKEN}`,
      });

      expect(response.status).toBe(403);
      expect(auth.refreshWebSession).not.toHaveBeenCalled();
    });
  });

  describe('POST web-session/logout', () => {
    it('ends the login named by the cookie and clears it', async () => {
      const response = await post('/web-session/logout', {
        ...PAGE_HEADERS,
        Cookie: `${COOKIE}=${OLD_TOKEN}`,
      });

      expect(response.status).toBe(204);
      expect(auth.logoutWebSession).toHaveBeenCalledWith(OLD_TOKEN);
      const cookie = response.headers.get('set-cookie') ?? '';
      expect(cookie).toContain(`${COOKIE}=;`);
      expect(cookie).toContain('Path=/api/v1/auth/web-session');
      expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
    });

    it('without a cookie still clears and answers 204', async () => {
      const response = await post('/web-session/logout', PAGE_HEADERS);

      expect(response.status).toBe(204);
      expect(auth.logoutWebSession).not.toHaveBeenCalled();
    });

    it('refuses a cross-origin sign-out', async () => {
      const response = await post('/web-session/logout', {
        ...PAGE_HEADERS,
        Origin: 'https://evil.example',
        Cookie: `${COOKIE}=${OLD_TOKEN}`,
      });

      expect(response.status).toBe(403);
      expect(auth.logoutWebSession).not.toHaveBeenCalled();
    });
  });
});
