import { Body, Controller, Get, Put, UseFilters, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightAdminTiktokAppUpdateRequest,
  type HighlightAdminTiktokAppView,
  Permission,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { highlightTiktokAppBodySchema } from '../dto/highlight-tiktok.dto';
import { HighlightTiktokAppService } from '../services/highlight-tiktok-app.service';

/** The TikTok app, for administrators. It works with the feature off. */
@UseGuards(PermissionGuard)
@RequirePermissions(Permission.ADMIN_HIGHLIGHTS_MANAGE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights/admin')
export class HighlightTiktokAppController {
  constructor(private readonly app: HighlightTiktokAppService) {}

  @Get('tiktok-app')
  view(): Promise<HighlightAdminTiktokAppView> {
    return this.app.view();
  }

  @Put('tiktok-app')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightTiktokAppBodySchema))
    body: HighlightAdminTiktokAppUpdateRequest,
  ): Promise<HighlightAdminTiktokAppView> {
    return this.app.update(user.id, body);
  }
}
