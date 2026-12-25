import type { DynamicModule, Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY, ROLES_KEY } from '@claw/shared-auth';
import { PermissionGuard, REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';

import { agentSettingsRegistry } from '../settings/agent.settings';
import { AgentTunableSettingsModule } from '../tunable-settings.module';
import { AgentSettingsActorResolver } from '../utilities/agent-settings-actor.resolver';

function controller(): Type<unknown> {
  const [shared] = Reflect.getMetadata('imports', AgentTunableSettingsModule) as DynamicModule[];
  return shared?.controllers?.[0] as Type<unknown>;
}

describe('agent-service settings registry', () => {
  it('keeps desktop control off until an admin turns it on', () => {
    const setting = agentSettingsRegistry.settings.desktopControlAllowed;
    expect(setting.key).toBe('agent.desktopControlAllowed');
    expect(setting.default).toBe(false);
    expect(setting.danger).toBe('dangerous');
  });

  it('is admin only, never public, and brings the permission guard itself', () => {
    expect(Reflect.getMetadata('path', controller())).toBe('agent/admin/tunable-settings');
    expect(Reflect.getMetadata(ROLES_KEY, controller())).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, controller())).toBeUndefined();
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

  it('lets only an admin edit', async () => {
    const resolver = new AgentSettingsActorResolver();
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
