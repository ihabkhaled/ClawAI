import { Injectable } from '@nestjs/common';
import type { SettingActor } from '@claw/shared-settings';
import { Permission } from '@claw/shared-types';
import type {
  TunableSettingsActorResolver,
  TunableSettingsCaller,
} from '@claw/shared-settings-nest';

import { UserRole } from '../../../common/enums';

/**
 * What the settings helpers need to know about the caller, taken from the verified token. file-service has no
 * role matrix of its own: `PermissionGuard` lets an ADMIN through every `@RequirePermissions` route (the same
 * rule as `hasPermission` in `@claw/shared-entitlements`), and the settings controller is ADMIN only, so an admin
 * holds both settings permissions here and nobody else reaches the service. A key that names its own
 * `editPermission` is checked against this list.
 */
@Injectable()
export class FileSettingsActorResolver implements TunableSettingsActorResolver {
  async resolve(caller: TunableSettingsCaller): Promise<SettingActor> {
    const isAdmin = caller.role === UserRole.ADMIN;
    return {
      id: caller.id,
      canEdit: isAdmin,
      permissions: isAdmin ? [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE] : [],
    };
  }
}
