import { Body, Controller, Delete, Get, Param, Put, Query } from '@nestjs/common';
import { RequirePermissions } from '@claw/shared-entitlements';
import type { SettingHistoryEntry, SettingListResponse, SettingView } from '@claw/shared-settings';
import { Permission } from '@claw/shared-types';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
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
import { toSettingActor } from '../utilities/tunable-setting-actor.utility';

/**
 * The generic admin settings API for the numbers chat-service owns (rule 76). It serves the definitions
 * and their bounds, so the admin page never writes a bound of its own. Reading is the ADMIN role plus
 * `ADMIN_SYSTEM_VIEW`; every write is `ADMIN_SETTINGS_MANAGE`, and the actor is the signed-in account, never
 * a body field.
 *
 * The path is `admin/chat/tunable-settings`, not `admin/tunable-settings`: the bare `/api/v1/admin` prefix goes to
 * auth-service, whose own registry owns `admin/tunable-settings`, so nginx needs a `/api/v1/admin/chat` location for this
 * service. Same shape, different owner; the frontend maps scope `chat` to this base.
 */
@Controller('admin/chat/tunable-settings')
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
