import { Body, Controller, Delete, Get, Param, Put, Query } from '@nestjs/common';
import type { SettingHistoryEntry, SettingListResponse, SettingView } from '@claw/shared-settings';
import { Permission } from '@claw/shared-types';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { RequirePermissions } from '../../../app/decorators/permissions.decorator';
import { Roles } from '../../../app/decorators/roles.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { UserRole } from '../../../common/enums';
import { type AuthenticatedUser } from '../../../common/types';
import {
  type TunableSettingHistoryQueryDto,
  tunableSettingHistoryQuerySchema,
  type TunableSettingKeyParamDto,
  tunableSettingKeyParamSchema,
  type TunableSettingResetDto,
  tunableSettingResetSchema,
  type TunableSettingUpdateDto,
  tunableSettingUpdateSchema,
} from '../dto/tunable-settings.dto';
import { TunableSettingsService } from '../services/tunable-settings.service';

/**
 * The generic admin settings API for the numbers auth-service owns (rule 76). It serves the definitions and
 * their bounds, so the admin page never writes a bound of its own. Reading is the ADMIN role plus
 * `ADMIN_SYSTEM_VIEW`; every write is `ADMIN_SETTINGS_MANAGE`, and the actor is the signed-in account, never
 * a body field. Routed under the already-proxied `/api/v1/admin` prefix. Not `admin/settings`: that path
 * belongs to the older key/value `SystemSetting` store.
 */
@Controller('admin/tunable-settings')
@Roles(UserRole.ADMIN)
export class AdminTunableSettingsController {
  constructor(private readonly settings: TunableSettingsService) {}

  @Get()
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  async list(@CurrentUser() actor: AuthenticatedUser): Promise<SettingListResponse> {
    return this.settings.list(actor.id);
  }

  @Get(':key/history')
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  async history(
    @Param(new ZodValidationPipe(tunableSettingKeyParamSchema)) params: TunableSettingKeyParamDto,
    @Query(new ZodValidationPipe(tunableSettingHistoryQuerySchema))
    query: TunableSettingHistoryQueryDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<SettingHistoryEntry[]> {
    return this.settings.history(actor.id, params.key, query.limit);
  }

  @Put(':key')
  @RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)
  async update(
    @Param(new ZodValidationPipe(tunableSettingKeyParamSchema)) params: TunableSettingKeyParamDto,
    @Body(new ZodValidationPipe(tunableSettingUpdateSchema)) dto: TunableSettingUpdateDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<SettingView> {
    return this.settings.update(actor.id, params.key, dto);
  }

  @Delete(':key')
  @RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)
  async reset(
    @Param(new ZodValidationPipe(tunableSettingKeyParamSchema)) params: TunableSettingKeyParamDto,
    @Body(new ZodValidationPipe(tunableSettingResetSchema)) dto: TunableSettingResetDto,
    @CurrentUser() actor: AuthenticatedUser,
  ): Promise<SettingView> {
    return this.settings.reset(actor.id, params.key, dto);
  }
}
