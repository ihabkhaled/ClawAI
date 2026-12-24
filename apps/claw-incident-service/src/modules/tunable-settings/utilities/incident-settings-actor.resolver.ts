import { Injectable } from '@nestjs/common';
import type { SettingActor } from '@claw/shared-settings';
import type {
  TunableSettingsActorResolver,
  TunableSettingsCaller,
} from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

/**
 * Who may read and who may write the settings. incident-service has no role matrix of its own: `PermissionGuard`
 * lets an ADMIN through every `@RequirePermissions` route (the same rule as `hasPermission` in
 * `@claw/shared-entitlements`), and the settings controller is ADMIN only, so an admin holds both settings
 * permissions here and nobody else reaches the service. Same rule as payment, routing and chat (ADR-300).
 */
@Injectable()
export class IncidentSettingsActorResolver implements TunableSettingsActorResolver {
  async resolve(caller: TunableSettingsCaller): Promise<SettingActor> {
    const isAdmin = caller.role === UserRole.ADMIN;
    return {
      id: caller.id,
      canEdit: isAdmin,
      permissions: isAdmin ? [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE] : [],
    };
  }
}
