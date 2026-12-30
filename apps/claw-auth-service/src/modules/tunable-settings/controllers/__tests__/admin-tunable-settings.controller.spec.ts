import { vi } from 'vitest';
import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Permission } from '@claw/shared-types';

import { RolesGuard } from '../../../../app/guards/roles.guard';
import { UserRole } from '../../../../common/enums';
import {
  ALL_PERMISSIONS,
  USER_DEFAULT_PERMISSIONS,
} from '../../../../common/constants/rbac.constants';
import { AdminTunableSettingsController } from '../admin-tunable-settings.controller';

type Handler = keyof Pick<AdminTunableSettingsController, 'list' | 'history' | 'update' | 'reset'>;

const VIEW = Permission.ADMIN_SYSTEM_VIEW;
const MANAGE = Permission.ADMIN_SETTINGS_MANAGE;

function contextFor(handler: Handler, role: UserRole): ExecutionContext {
  return {
    getHandler: () => AdminTunableSettingsController.prototype[handler],
    getClass: () => AdminTunableSettingsController,
    switchToHttp: () => ({ getRequest: () => ({ user: { id: 'u1', role } }) }),
  } as never;
}

async function allowed(handler: Handler, role: UserRole, held: Permission[]): Promise<boolean> {
  const guard = new RolesGuard(new Reflector(), {
    resolvePermissionsForRequest: vi.fn().mockResolvedValue(held),
  } as never);
  return guard.canActivate(contextFor(handler, role));
}

describe('AdminTunableSettingsController guards', () => {
  // [who, role, permissions held, list, history, update, reset]
  it.each([
    ['an ADMIN with both permissions', UserRole.ADMIN, [VIEW, MANAGE], true, true, true, true],
    ['an ADMIN who may only view', UserRole.ADMIN, [VIEW], true, true, false, false],
    ['an ADMIN who may only manage', UserRole.ADMIN, [MANAGE], false, false, true, true],
    ['an ADMIN with neither', UserRole.ADMIN, [], false, false, false, false],
    ['a USER holding both permissions', UserRole.USER, [VIEW, MANAGE], false, false, false, false],
    ['a USER with none', UserRole.USER, [], false, false, false, false],
  ] as const)('%s', async (_who, role, held, list, history, update, reset) => {
    expect(await allowed('list', role, [...held])).toBe(list);
    expect(await allowed('history', role, [...held])).toBe(history);
    expect(await allowed('update', role, [...held])).toBe(update);
    expect(await allowed('reset', role, [...held])).toBe(reset);
  });

  it('refuses an unauthenticated request on every route', async () => {
    const guard = new RolesGuard(new Reflector(), {
      resolvePermissionsForRequest: vi.fn().mockResolvedValue([VIEW, MANAGE]),
    } as never);
    for (const handler of ['list', 'history', 'update', 'reset'] as const) {
      const context = {
        getHandler: () => AdminTunableSettingsController.prototype[handler],
        getClass: () => AdminTunableSettingsController,
        switchToHttp: () => ({ getRequest: () => ({}) }),
      } as never;
      await expect(guard.canActivate(context)).resolves.toBe(false);
    }
  });

  it('keeps ADMIN_SETTINGS_MANAGE ADMIN-only: in the admin catalogue, in no default user grant', () => {
    expect(ALL_PERMISSIONS).toContain(MANAGE);
    expect(USER_DEFAULT_PERMISSIONS).not.toContain(MANAGE);
  });
});

describe('AdminTunableSettingsController delegation', () => {
  const actor = { id: 'admin-1', email: 'a@example.com', role: UserRole.ADMIN, sessionId: 's1' };

  function build() {
    const settings = {
      list: vi.fn().mockResolvedValue({ scope: 'auth', items: [] }),
      history: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({ key: 'auth.k' }),
      reset: vi.fn().mockResolvedValue({ key: 'auth.k' }),
    };
    return { settings, controller: new AdminTunableSettingsController(settings as never) };
  }

  it('takes the actor from the signed-in account, never from the body', async () => {
    const { controller, settings } = build();
    await controller.update(
      { key: 'auth.k' },
      { value: 5, reason: 'why', expectedVersion: 2, actor: 'someone-else' } as never,
      actor,
    );
    await controller.reset({ key: 'auth.k' }, { reason: 'why' }, actor);
    await controller.list(actor);

    expect(settings.update).toHaveBeenCalledWith('admin-1', 'auth.k', expect.any(Object));
    expect(settings.reset).toHaveBeenCalledWith('admin-1', 'auth.k', { reason: 'why' });
    expect(settings.list).toHaveBeenCalledWith('admin-1');
  });

  it('passes the history limit through', async () => {
    const { controller, settings } = build();
    await controller.history({ key: 'auth.k' }, { limit: 25 }, { id: 'admin-1' } as never);
    expect(settings.history).toHaveBeenCalledWith('admin-1', 'auth.k', 25);
  });
});
