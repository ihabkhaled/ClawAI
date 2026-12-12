import { Body, Controller, Delete, Get, Param, Put, Query } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import type { SettingHistoryEntry, SettingListResponse, SettingView } from '@claw/shared-settings';
import { type AuthenticatedUser, Permission, UserRole } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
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
import { toSettingActor } from '../utilities/tunable-setting-actor.utility';

/**
 * The generic admin settings API for the numbers payment-service owns (rule 76). It serves the definitions
 * and their bounds, so the admin page never writes a bound of its own. Reading is the ADMIN role plus
 * `ADMIN_SYSTEM_VIEW`; every write is `ADMIN_SETTINGS_MANAGE`, and the actor is the signed-in account, never
 * a body field.
 *
 * The path is `admin/billing/tunable-settings`, not `admin/tunable-settings`: nginx sends `/api/v1/admin/billing`
 * to this service and the bare `/api/v1/admin` prefix to auth-service, whose own registry owns
 * `admin/tunable-settings`. Same shape, different owner, so the frontend maps scope `payment` to this base.
 */
@Controller('admin/billing/tunable-settings')
@Roles(UserRole.ADMIN)
export class AdminTunableSettingsController {
  constructor(private readonly settings: TunableSettingsService) {}

  @Get()
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  async list(@CurrentUser() user: AuthenticatedUser): Promise<SettingListResponse> {
    return this.settings.list(toSettingActor(user));
  }

  @Get(':key/history')
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  async history(
    @Param(new ZodValidationPipe(tunableSettingKeyParamSchema)) params: TunableSettingKeyParamDto,
    @Query(new ZodValidationPipe(tunableSettingHistoryQuerySchema))
    query: TunableSettingHistoryQueryDto,
  ): Promise<SettingHistoryEntry[]> {
    return this.settings.history(params.key, query.limit);
  }

  @Put(':key')
  @RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)
  async update(
    @Param(new ZodValidationPipe(tunableSettingKeyParamSchema)) params: TunableSettingKeyParamDto,
    @Body(new ZodValidationPipe(tunableSettingUpdateSchema)) dto: TunableSettingUpdateDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SettingView> {
    return this.settings.update(toSettingActor(user), params.key, dto);
  }

  @Delete(':key')
  @RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)
  async reset(
    @Param(new ZodValidationPipe(tunableSettingKeyParamSchema)) params: TunableSettingKeyParamDto,
    @Body(new ZodValidationPipe(tunableSettingResetSchema)) dto: TunableSettingResetDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SettingView> {
    return this.settings.reset(toSettingActor(user), params.key, dto);
  }
}
