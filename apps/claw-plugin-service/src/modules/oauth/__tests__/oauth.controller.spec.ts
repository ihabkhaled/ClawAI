import 'reflect-metadata';
import { Permission, UserRole } from '@claw/shared-types';

import {
  buildGuards,
  GUARD_SECRET,
  runGuards,
  signToken,
} from '../../__tests__/controller-guards.fixture';
import { OAuthController } from '../controllers/oauth.controller';
import { INSTALL_ID, SERVER_ID, USER } from './oauth-fixtures';

const STARTED = {
  authorizeUrl: 'https://login.vendor.example.com/authorize?state=s',
  expiresAt: '2026-12-10T00:10:00.000Z',
  cookie: { name: 'claw_plugin_oauth_abc', value: 'secret-cookie', maxAgeMs: 600_000 },
};
const AUTH_USER = { id: USER } as never;

function build() {
  const signIn = {
    start: vi.fn().mockResolvedValue(STARTED),
    complete: vi.fn().mockResolvedValue({
      redirectTo: '/plugins/vendor?connected=1',
      clearCookie: STARTED.cookie.name,
    }),
  };
  const response = {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
    redirect: vi.fn(),
    setHeader: vi.fn(),
  };
  return { controller: new OAuthController(signIn as never), signIn, response };
}

describe('OAuthController', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', GUARD_SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('starts an install sign-in for the JWT user and binds it to this browser with a strict cookie', async () => {
    const { controller, signIn, response } = build();

    const body = await controller.startForInstall(AUTH_USER, INSTALL_ID, response as never);

    expect(signIn.start).toHaveBeenCalledWith({ kind: 'INSTALL', userId: USER, id: INSTALL_ID });
    expect(body).toEqual({ authorizeUrl: STARTED.authorizeUrl, expiresAt: STARTED.expiresAt });
    expect(response.cookie).toHaveBeenCalledWith('claw_plugin_oauth_abc', 'secret-cookie', {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/v1/plugins/oauth',
      maxAge: 600_000,
    });
  });

  it('starts a server sign-in for the JWT user', async () => {
    const { controller, signIn, response } = build();

    await controller.startForServer(AUTH_USER, SERVER_ID, response as never);

    expect(signIn.start).toHaveBeenCalledWith({ kind: 'SERVER', userId: USER, id: SERVER_ID });
  });

  it('redirects the callback, clears the cookie and leaks no referrer', async () => {
    const { controller, signIn, response } = build();
    const request = { headers: { cookie: 'a=b' } };

    await controller.callback({ code: 'c', state: 's' }, request as never, response as never);

    expect(signIn.complete).toHaveBeenCalledWith({ code: 'c', state: 's' }, 'a=b');
    expect(response.clearCookie).toHaveBeenCalledWith('claw_plugin_oauth_abc', {
      path: '/api/v1/plugins/oauth',
    });
    expect(response.setHeader).toHaveBeenCalledWith('Referrer-Policy', 'no-referrer');
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(response.redirect).toHaveBeenCalledWith(302, '/plugins/vendor?connected=1');
  });

  it.each([
    ['startForInstall', Permission.PLUGINS_INSTALL],
    ['startForServer', Permission.PLUGINS_MANAGE_OWN_SERVERS],
  ] as const)('%s needs a signed-in user with %s', async (name, permission) => {
    const handler = OAuthController.prototype[name] as never;
    const token = `Bearer ${signToken(UserRole.USER)}`;

    await expect(
      Promise.resolve().then(() => runGuards(buildGuards([permission]), OAuthController, handler)),
    ).rejects.toThrow();
    await expect(
      runGuards(buildGuards([Permission.PLUGINS_USE]), OAuthController, handler, token),
    ).rejects.toThrow();
    await expect(
      runGuards(buildGuards([permission]), OAuthController, handler, token),
    ).resolves.toBe(true);
  });

  it('lets the provider redirect arrive without a JWT', async () => {
    await expect(
      runGuards(buildGuards([]), OAuthController, OAuthController.prototype.callback as never),
    ).resolves.toBe(true);
  });
});
