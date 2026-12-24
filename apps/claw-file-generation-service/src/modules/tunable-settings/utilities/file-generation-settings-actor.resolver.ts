import { Injectable } from '@nestjs/common';
import type { SettingActor } from '@claw/shared-settings';
import type {
  TunableSettingsActorResolver,
  TunableSettingsCaller,
} from '@claw/shared-settings-nest';
import { Permission } from '@claw/shared-types';

import { UserRole } from '../../../common/enums';

/**
 * Who may read and write the settings. The controller is ADMIN only and an ADMIN holds every
 * permission (`hasPermission` in `@claw/shared-entitlements`), so nobody else reaches this.
 */
@Injectable()
export class FileGenerationSettingsActorResolver implements TunableSettingsActorResolver {
  async resolve(caller: TunableSettingsCaller): Promise<SettingActor> {
    const isAdmin = caller.role === UserRole.ADMIN;
    return {
      id: caller.id,
      canEdit: isAdmin,
      permissions: isAdmin ? [Permission.ADMIN_SYSTEM_VIEW, Permission.ADMIN_SETTINGS_MANAGE] : [],
    };
  }
}
