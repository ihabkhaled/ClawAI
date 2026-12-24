import { Injectable } from '@nestjs/common';
import type { SettingActor } from '@claw/shared-settings';
import type {
  TunableSettingsActorResolver,
  TunableSettingsCaller,
} from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

/**
 * Who may read and write this service's settings. The controller is ADMIN only and this service has
 * no role matrix, so an admin holds both settings permissions and nobody else holds any.
 */
@Injectable()
export class ImageSettingsActorResolver implements TunableSettingsActorResolver {
  resolve(caller: TunableSettingsCaller): Promise<SettingActor> {
    const isAdmin = caller.role === UserRole.ADMIN;
    return Promise.resolve({
      id: caller.id,
      canEdit: isAdmin,
      permissions: isAdmin ? [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE] : [],
    });
  }
}
