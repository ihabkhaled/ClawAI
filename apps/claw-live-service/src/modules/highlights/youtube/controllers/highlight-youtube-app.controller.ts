import { Body, Controller, Get, Put, UseFilters, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightAdminYoutubeAppUpdateRequest,
  type HighlightAdminYoutubeAppView,
  Permission,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { highlightYoutubeAppBodySchema } from '../dto/highlight-youtube.dto';
import { HighlightYoutubeAppService } from '../services/highlight-youtube-app.service';

/** The Google OAuth app, for administrators. It works with the feature off. */
@UseGuards(PermissionGuard)
@RequirePermissions(Permission.ADMIN_HIGHLIGHTS_MANAGE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights/admin')
export class HighlightYoutubeAppController {
  constructor(private readonly app: HighlightYoutubeAppService) {}

  @Get('youtube-app')
  view(): Promise<HighlightAdminYoutubeAppView> {
    return this.app.view();
  }

  @Put('youtube-app')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightYoutubeAppBodySchema))
    body: HighlightAdminYoutubeAppUpdateRequest,
  ): Promise<HighlightAdminYoutubeAppView> {
    return this.app.update(user.id, body);
  }
}
