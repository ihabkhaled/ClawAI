import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Permission, UserRole } from '@claw/shared-types';

import {
  buildGuards,
  GUARD_SECRET,
  runGuards,
  signToken,
} from '../../__tests__/controller-guards.fixture';
import { OAuthAppsAdminController } from '../controllers/oauth-apps-admin.controller';

type Handler = (...args: never[]) => unknown;
const proto = OAuthAppsAdminController.prototype as unknown as Record<string, Handler>;

describe('OAuth apps admin: RBAC', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', GUARD_SECRET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('requires PLUGINS_ADMIN on the whole controller', () => {
    expect(Reflect.getMetadata('claw:require-permissions', OAuthAppsAdminController)).toEqual([
      Permission.PLUGINS_ADMIN,
    ]);
  });

  it.each(['list', 'put', 'remove'])(
    '%s answers 401 with no token and 403 without admin',
    async (name) => {
      const handler = proto[name] as Handler;
      const guards = buildGuards([Permission.PLUGINS_ADMIN]);

      await expect(runGuards(guards, OAuthAppsAdminController, handler)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      await expect(
        runGuards(
          buildGuards([Permission.PLUGINS_USE, Permission.PLUGINS_INSTALL]),
          OAuthAppsAdminController,
          handler,
          `Bearer ${signToken(UserRole.USER)}`,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );
});
