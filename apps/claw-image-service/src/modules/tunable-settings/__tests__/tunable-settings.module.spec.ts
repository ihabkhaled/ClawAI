import type { DynamicModule, Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PermissionGuard, REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { Permission, UserRole as SharedUserRole } from '@claw/shared-types';

import { ROLES_KEY } from '../../../app/decorators/roles.decorator';
import { UserRole } from '../../../common/enums';
import { ImageTunableSettingsModule } from '../tunable-settings.module';
import { createSettingsException } from '../utilities/create-settings-exception.utility';
import { ImageSettingsActorResolver } from '../utilities/image-settings-actor.resolver';

function controller(): Type<unknown> {
  const [shared] = Reflect.getMetadata('imports', ImageTunableSettingsModule) as DynamicModule[];
  return shared?.controllers?.[0] as Type<unknown>;
}

describe('image-service settings admin API', () => {
  it('is admin only and brings the permission guard itself', () => {
    expect(Reflect.getMetadata('path', controller())).toBe('admin/media/tunable-settings');
    expect(Reflect.getMetadata(ROLES_KEY, controller())).toEqual([UserRole.ADMIN]);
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
});

describe('ImageSettingsActorResolver', () => {
  it('lets only an admin edit', async () => {
    const resolver = new ImageSettingsActorResolver();
    expect(await resolver.resolve({ id: 'a', role: SharedUserRole.ADMIN })).toMatchObject({
      canEdit: true,
      permissions: [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE],
    });
    for (const role of [SharedUserRole.USER, undefined]) {
      expect(await resolver.resolve({ id: 'u', role })).toEqual({
        id: 'u',
        canEdit: false,
        permissions: [],
      });
    }
  });
});

describe('createSettingsException', () => {
  it('keeps the status and the machine code', () => {
    const error = createSettingsException({
      message: 'Out of range',
      code: 'SETTING_OUT_OF_RANGE',
      status: 400,
      details: {},
    });
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse()).toMatchObject({ code: 'SETTING_OUT_OF_RANGE' });
  });
});
