import type { DynamicModule, Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY, ROLES_KEY } from '@claw/shared-auth';
import { PermissionGuard, REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';

import { HIGHLIGHT_WORKER_TABLE_GRANTS } from '../../highlights/gateway/constants/highlight-worker-grants.constants';
import { LiveTunableSettingsModule } from '../tunable-settings.module';
import { createSettingsException } from '../utilities/create-settings-exception.utility';
import { LiveSettingsActorResolver } from '../utilities/live-settings-actor.resolver';

function controller(): Type<unknown> {
  const [shared] = Reflect.getMetadata('imports', LiveTunableSettingsModule) as DynamicModule[];
  return shared?.controllers?.[0] as Type<unknown>;
}

describe('live-service settings admin API', () => {
  it('is admin only, never public, and brings the permission guard itself', () => {
    expect(Reflect.getMetadata('path', controller())).toBe('live/admin/tunable-settings');
    expect(Reflect.getMetadata(ROLES_KEY, controller())).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, controller())).toBeUndefined();
    // No APP_GUARD of this service checks permissions, so without this they would not be enforced.
    expect(Reflect.getMetadata(GUARDS_METADATA, controller())).toEqual([PermissionGuard]);
  });

  it.each([
    ['list', Permission.ADMIN_SYSTEM_VIEW],
    ['history', Permission.ADMIN_SYSTEM_VIEW],
    ['update', Permission.ADMIN_SETTINGS_MANAGE],
    ['reset', Permission.ADMIN_SETTINGS_MANAGE],
  ])('%s needs %s', (method, permission) => {
    const { prototype } = controller() as { prototype: Record<string, object> };
    expect(Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, prototype[method] ?? {})).toEqual([
      permission,
    ]);
  });

  it('gives the highlight worker no grant on the settings tables', () => {
    const tables = HIGHLIGHT_WORKER_TABLE_GRANTS.map(([table]) => table);
    expect(tables.filter((table) => table.startsWith('tunable_setting'))).toEqual([]);
  });
});

describe('LiveSettingsActorResolver', () => {
  it('lets only an admin edit', async () => {
    const resolver = new LiveSettingsActorResolver();
    expect(await resolver.resolve({ id: 'a', role: UserRole.ADMIN })).toMatchObject({
      canEdit: true,
      permissions: [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE],
    });
    for (const role of [UserRole.OPERATOR, UserRole.VIEWER, undefined]) {
      expect(await resolver.resolve({ id: 'u', role })).toEqual({
        id: 'u',
        canEdit: false,
        permissions: [],
      });
    }
  });
});

describe('createSettingsException', () => {
  it('sends only the bounds and the version of the details', () => {
    const error = createSettingsException({
      message: 'Out of range',
      code: 'SETTING_OUT_OF_RANGE',
      status: 400,
      details: { min: 1, max: 4, secret: 'never' },
    } as never);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toEqual({
      statusCode: 400,
      message: 'Out of range',
      code: 'SETTING_OUT_OF_RANGE',
      min: 1,
      max: 4,
    });
  });
});
