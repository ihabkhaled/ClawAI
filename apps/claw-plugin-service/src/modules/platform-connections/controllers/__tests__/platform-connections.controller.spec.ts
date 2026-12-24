import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Permission, UserRole } from '@claw/shared-types';

import {
  buildGuards,
  GUARD_SECRET,
  runGuards,
  signToken,
} from '../../../__tests__/controller-guards.fixture';
import { permissionBodySchema } from '../../dto/platform-connections.dto';
import { PlatformConnectionsController } from '../platform-connections.controller';

type Handler = (...args: never[]) => unknown;
const proto = PlatformConnectionsController.prototype as unknown as Record<string, Handler>;
const ROUTES: Array<[string, Handler, Permission]> = [
  ['list', proto['list'] as Handler, Permission.PLUGINS_USE],
  ['setPermission', proto['setPermission'] as Handler, Permission.PLUGINS_INSTALL],
  ['refreshTools', proto['refreshTools'] as Handler, Permission.PLUGINS_INSTALL],
  ['disconnect', proto['disconnect'] as Handler, Permission.PLUGINS_INSTALL],
];

describe('PlatformConnectionsController', () => {
  const previousSecret = process.env['JWT_SECRET'];
  beforeEach(() => {
    process.env['JWT_SECRET'] = GUARD_SECRET;
  });
  afterEach(() => {
    if (previousSecret === undefined) delete process.env['JWT_SECRET'];
    else process.env['JWT_SECRET'] = previousSecret;
  });

  describe.each(ROUTES)('guards on %s', (_name, handler, permission) => {
    it('answers 401 with no token', async () => {
      await expect(
        runGuards(buildGuards([permission]), PlatformConnectionsController, handler),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('answers 403 without the permission', async () => {
      const failure = await runGuards(
        buildGuards([]),
        PlatformConnectionsController,
        handler,
        `Bearer ${signToken(UserRole.USER)}`,
      ).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ForbiddenException);
    });

    it('lets a user with the permission through', async () => {
      await expect(
        runGuards(
          buildGuards([permission]),
          PlatformConnectionsController,
          handler,
          `Bearer ${signToken(UserRole.USER)}`,
        ),
      ).resolves.toBe(true);
    });
  });

  it('takes the owner from the token, never from the request', async () => {
    const connections = {
      list: vi.fn(),
      setPermission: vi.fn(),
      refreshTools: vi.fn(),
      disconnect: vi.fn(),
    };
    const controller = new PlatformConnectionsController(connections as never);
    const user = { id: 'user-7', email: 'u@claw.local', role: UserRole.USER, sessionId: 's' };
    controller.list(user, undefined);
    await controller.setPermission(
      user,
      'github',
      permissionBodySchema.parse({
        toolName: 'search',
        permission: 'NEVER',
      }),
    );
    await controller.refreshTools(user, 'github');
    await controller.disconnect(user, 'github');
    expect(connections.list).toHaveBeenCalledWith('user-7', false, expect.anything());
    expect(connections.setPermission.mock.calls[0]?.[0]).toBe('user-7');
    expect(connections.refreshTools).toHaveBeenCalledWith('user-7', 'github');
    expect(connections.disconnect).toHaveBeenCalledWith('user-7', 'github');
  });

  it('shows admin-only rows only to the ADMIN role', () => {
    const connections = { list: vi.fn() };
    const controller = new PlatformConnectionsController(connections as never);
    controller.list(
      { id: 'a', email: 'a@claw.local', role: UserRole.ADMIN, sessionId: 's' },
      undefined,
    );
    expect(connections.list.mock.calls[0]?.[1]).toBe(true);
  });

  it('refuses a rule with both a tool and a risk, or neither', () => {
    expect(permissionBodySchema.safeParse({ permission: 'ALWAYS' }).success).toBe(false);
    expect(
      permissionBodySchema.safeParse({ toolName: 'a', risk: 'READ', permission: 'ALWAYS' }).success,
    ).toBe(false);
    expect(permissionBodySchema.safeParse({ risk: 'READ', permission: 'ALWAYS' }).success).toBe(
      true,
    );
  });
});
