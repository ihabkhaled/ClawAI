import { vi } from 'vitest';
import { type ExecutionContext } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  type EntitlementsAdapter,
  PermissionGuard,
  REQUIRE_PERMISSIONS_KEY,
} from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';

import { ROLES_KEY } from '../../../../app/decorators/roles.decorator';
import { RolesGuard } from '../../../../app/guards/roles.guard';
import { UserRole } from '../../../../common/enums';
import { AdminTunableSettingsController } from '../admin-tunable-settings.controller';

type Handler = keyof Pick<AdminTunableSettingsController, 'list' | 'history' | 'update' | 'reset'>;

const HANDLERS: Handler[] = ['list', 'history', 'update', 'reset'];
const VIEW = Permission.ADMIN_SYSTEM_VIEW;
const MANAGE = Permission.ADMIN_SETTINGS_MANAGE;

function contextFor(handler: Handler, user?: { id: string; role: UserRole }): ExecutionContext {
  return {
    getHandler: () => AdminTunableSettingsController.prototype[handler],
    getClass: () => AdminTunableSettingsController,
    switchToHttp: () => ({ getRequest: () => (user === undefined ? {} : { user }) }),
  } as never;
}

/** Both guards the service registers globally, in order: the role gate, then the permission gate. */
async function allowed(
  handler: Handler,
  role: UserRole | null,
  held: Permission[],
): Promise<boolean> {
  const reflector = new Reflector();
  const adapter = {
    getEntitlements: vi.fn().mockResolvedValue({ isAdmin: false, permissions: held }),
  } as unknown as EntitlementsAdapter;
  const context = contextFor(handler, role === null ? undefined : { id: 'u1', role });
  if (!new RolesGuard(reflector).canActivate(context)) {
    return false;
  }
  try {
    return await new PermissionGuard(reflector, adapter).canActivate(context);
  } catch {
    return false;
  }
}

describe('AdminTunableSettingsController guards', () => {
  it('serves the admin API under the path nginx already sends to routing-service', () => {
    expect(Reflect.getMetadata(PATH_METADATA, AdminTunableSettingsController)).toBe(
      'routing/tunable-settings',
    );
  });

  it('is ADMIN only at the class level', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AdminTunableSettingsController)).toEqual([
      UserRole.ADMIN,
    ]);
  });

  it('asks ADMIN_SYSTEM_VIEW to read and ADMIN_SETTINGS_MANAGE to write', () => {
    const required = (handler: Handler): unknown =>
      Reflect.getMetadata(
        REQUIRE_PERMISSIONS_KEY,
        AdminTunableSettingsController.prototype[handler],
      );

    expect(required('list')).toEqual([VIEW]);
    expect(required('history')).toEqual([VIEW]);
    expect(required('update')).toEqual([MANAGE]);
    expect(required('reset')).toEqual([MANAGE]);
  });

  it.each([
    ['an ADMIN', UserRole.ADMIN, true],
    ['an OPERATOR holding both permissions', UserRole.OPERATOR, false],
    ['a VIEWER holding none', UserRole.VIEWER, false],
  ] as const)('%s on every route: allowed = %s', async (_who, role, expected) => {
    for (const handler of HANDLERS) {
      expect(await allowed(handler, role, [VIEW, MANAGE])).toBe(expected);
    }
  });

  it('refuses an unauthenticated request on every route', async () => {
    for (const handler of HANDLERS) {
      expect(await allowed(handler, null, [VIEW, MANAGE])).toBe(false);
    }
  });
});

describe('AdminTunableSettingsController delegation', () => {
  const user = { id: 'admin-1', email: 'a@example.com', role: UserRole.ADMIN };
  const actor = {
    id: 'admin-1',
    canEdit: true,
    permissions: [VIEW, MANAGE],
  };

  function build() {
    const settings = {
      list: vi.fn().mockResolvedValue({ scope: 'routing', items: [] }),
      history: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({ key: 'routing.k' }),
      reset: vi.fn().mockResolvedValue({ key: 'routing.k' }),
    };
    return { settings, controller: new AdminTunableSettingsController(settings as never) };
  }

  it('takes the actor from the signed-in account, never from the body', async () => {
    const { controller, settings } = build();
    await controller.update(
      { key: 'routing.k' },
      { value: 5, reason: 'why', expectedVersion: 2, actor: 'someone-else' } as never,
      user,
    );
    await controller.reset({ key: 'routing.k' }, { reason: 'why' }, user);
    await controller.list(user);

    expect(settings.update).toHaveBeenCalledWith(actor, 'routing.k', expect.any(Object));
    expect(settings.reset).toHaveBeenCalledWith(actor, 'routing.k', { reason: 'why' });
    expect(settings.list).toHaveBeenCalledWith(actor);
  });

  it('passes the history limit through', async () => {
    const { controller, settings } = build();
    await controller.history({ key: 'routing.k' }, { limit: 25 });
    expect(settings.history).toHaveBeenCalledWith('routing.k', 25);
  });
});
