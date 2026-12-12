import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Put,
  Query,
  type Type,
} from '@nestjs/common';
import type { SettingHistoryEntry, SettingListResponse, SettingView } from '@claw/shared-settings';

import {
  TUNABLE_SETTINGS_READ_METHODS,
  TUNABLE_SETTINGS_WRITE_METHODS,
} from '../constants/tunable-settings.constants';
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
import { TunableSettingsZodValidationPipe } from '../pipes/tunable-settings-zod-validation.pipe';
import { TunableSettingsService } from '../services/tunable-settings.service';
import type { TunableSettingsControllerOptions } from '../types/tunable-settings-module.types';
import type { TunableSettingsCaller } from '../types/tunable-settings.types';
import { applyMethodDecorators } from '../utilities/apply-method-decorators.utility';

/**
 * Makes the generic admin settings controller for one service. A route prefix is a decorator argument, so it
 * cannot be a module option on one shared class; the factory returns a class whose prefix, class decorators
 * (the ADMIN role), read and write permission decorators and `CurrentUser` decorator are the service's own.
 * Everything else is identical for every service: the four routes, their validation and the service call.
 *
 * Reading is the read decorators (ADMIN_SYSTEM_VIEW); every write is the write decorators
 * (ADMIN_SETTINGS_MANAGE); the actor is the signed-in account, never a body field.
 */
export function createAdminTunableSettingsController(
  options: TunableSettingsControllerOptions,
): Type<unknown> {
  const currentUser = options.currentUser;

  class AdminTunableSettingsController {
    constructor(
      @Inject(TunableSettingsService) private readonly settings: TunableSettingsService,
    ) {}

    @Get()
    async list(@currentUser() caller: TunableSettingsCaller): Promise<SettingListResponse> {
      return this.settings.list(caller);
    }

    @Get(':key/history')
    async history(
      @Param(new TunableSettingsZodValidationPipe(tunableSettingKeyParamSchema))
      params: TunableSettingKeyParamDto,
      @Query(new TunableSettingsZodValidationPipe(tunableSettingHistoryQuerySchema))
      query: TunableSettingHistoryQueryDto,
    ): Promise<SettingHistoryEntry[]> {
      return this.settings.history(params.key, query.limit);
    }

    @Put(':key')
    async update(
      @Param(new TunableSettingsZodValidationPipe(tunableSettingKeyParamSchema))
      params: TunableSettingKeyParamDto,
      @Body(new TunableSettingsZodValidationPipe(tunableSettingUpdateSchema))
      dto: TunableSettingUpdateDto,
      @currentUser() caller: TunableSettingsCaller,
    ): Promise<SettingView> {
      return this.settings.update(caller, params.key, dto);
    }

    @Delete(':key')
    async reset(
      @Param(new TunableSettingsZodValidationPipe(tunableSettingKeyParamSchema))
      params: TunableSettingKeyParamDto,
      @Body(new TunableSettingsZodValidationPipe(tunableSettingResetSchema))
      dto: TunableSettingResetDto,
      @currentUser() caller: TunableSettingsCaller,
    ): Promise<SettingView> {
      return this.settings.reset(caller, params.key, dto);
    }
  }

  applyMethodDecorators(
    AdminTunableSettingsController.prototype,
    TUNABLE_SETTINGS_READ_METHODS,
    options.readDecorators,
  );
  applyMethodDecorators(
    AdminTunableSettingsController.prototype,
    TUNABLE_SETTINGS_WRITE_METHODS,
    options.writeDecorators,
  );
  for (const decorate of options.classDecorators) {
    decorate(AdminTunableSettingsController);
  }
  Controller(options.routePrefix)(AdminTunableSettingsController);
  return AdminTunableSettingsController;
}
