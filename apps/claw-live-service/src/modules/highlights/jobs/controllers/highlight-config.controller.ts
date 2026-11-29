import { Controller, Get, UseFilters, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightConfigResponse,
  Permission,
} from '@claw/shared-types';

import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HighlightConfigService } from '../services/highlight-config.service';

/** Answers while the feature is off: the frontend decides from it what to show. */
@UseGuards(PermissionGuard)
@RequirePermissions(Permission.HIGHLIGHTS_USE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightConfigController {
  constructor(private readonly configs: HighlightConfigService) {}

  @Get('config')
  config(@CurrentUser() user: AuthenticatedUser): Promise<HighlightConfigResponse> {
    return this.configs.config(user.id);
  }
}
