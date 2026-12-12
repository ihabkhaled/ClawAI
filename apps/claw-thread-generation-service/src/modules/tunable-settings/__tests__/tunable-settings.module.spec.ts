import type { DynamicModule, Type } from '@nestjs/common';
import { IS_PUBLIC_KEY, ROLES_KEY } from '@claw/shared-auth';
import { REQUIRE_PERMISSIONS_KEY } from '@claw/shared-entitlements';
import { CachedSettingsReader } from '@claw/shared-settings';
import { TunableSettingsModule as SharedTunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

import { TunableSettingsModule } from '../tunable-settings.module';

function sharedModule(): DynamicModule {
  const imports = Reflect.getMetadata('imports', TunableSettingsModule) as DynamicModule[];
  const dynamic = imports.find((entry) => entry.module === SharedTunableSettingsModule);
  if (dynamic === undefined) throw new Error('the shared module is not registered');
  return dynamic;
}

function controllerOf(dynamic: DynamicModule): Type<unknown> {
  const [controller] = dynamic.controllers ?? [];
  if (controller === undefined) throw new Error('no controller');
  return controller as Type<unknown>;
}

describe('thread-generation TunableSettingsModule wiring', () => {
  it('registers the shared module exactly once and re-exports it for other modules', () => {
    const imports = Reflect.getMetadata('imports', TunableSettingsModule) as DynamicModule[];

    expect(imports).toHaveLength(1);
    expect(Reflect.getMetadata('exports', TunableSettingsModule)).toEqual([
      SharedTunableSettingsModule,
    ]);
  });

  it('serves the admin API under admin/thread-generation/tunable-settings', () => {
    expect(Reflect.getMetadata('path', controllerOf(sharedModule()))).toBe(
      'admin/thread-generation/tunable-settings',
    );
  });

  it('is ADMIN only and not a public route', () => {
    const controller = controllerOf(sharedModule());

    expect(Reflect.getMetadata(ROLES_KEY, controller)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, controller)).toBeUndefined();
  });

  it('reads with ADMIN_SYSTEM_VIEW and writes with ADMIN_SETTINGS_MANAGE', () => {
    const { prototype } = controllerOf(sharedModule()) as { prototype: Record<string, unknown> };
    const permissionsOf = (method: string): unknown =>
      Reflect.getMetadata(REQUIRE_PERMISSIONS_KEY, prototype[method] as object);

    expect(permissionsOf('list')).toEqual([Permission.ADMIN_SYSTEM_VIEW]);
    expect(permissionsOf('history')).toEqual([Permission.ADMIN_SYSTEM_VIEW]);
    expect(permissionsOf('update')).toEqual([Permission.ADMIN_SETTINGS_MANAGE]);
    expect(permissionsOf('reset')).toEqual([Permission.ADMIN_SETTINGS_MANAGE]);
  });

  it('exports the reader so other modules can inject CachedSettingsReader by class', () => {
    expect(sharedModule().exports).toContain(CachedSettingsReader);
  });
});
