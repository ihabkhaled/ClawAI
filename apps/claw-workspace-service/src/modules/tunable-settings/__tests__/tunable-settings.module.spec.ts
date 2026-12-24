import type { DynamicModule, Type } from '@nestjs/common';
import { IS_PUBLIC_KEY, ROLES_KEY } from '@claw/shared-auth';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';

import { WorkspaceTunableSettingsModule } from '../tunable-settings.module';
import { WorkspaceSettingsActorResolver } from '../utilities/workspace-settings-actor.resolver';

function controller(): Type<unknown> {
  const imports = Reflect.getMetadata('imports', WorkspaceTunableSettingsModule) as DynamicModule[];
  return imports[0]?.controllers?.[0] as Type<unknown>;
}

describe('workspace-service settings admin API', () => {
  it('is admin only and never public', () => {
    expect(Reflect.getMetadata('path', controller())).toBe('workspace/admin/tunable-settings');
    expect(Reflect.getMetadata(ROLES_KEY, controller())).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, controller())).toBeUndefined();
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

describe('WorkspaceSettingsActorResolver', () => {
  it('lets only an admin edit', async () => {
    const resolver = new WorkspaceSettingsActorResolver();
    expect(await resolver.resolve({ id: 'a', role: UserRole.ADMIN })).toMatchObject({
      canEdit: true,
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
