import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightAdminSourceFetchTestResult,
  type HighlightAdminSourceFetchUpdateRequest,
  type HighlightAdminSourceFetchView,
  Permission,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HIGHLIGHT_SOURCE_FETCH_TEST_THROTTLE } from '../constants/highlight-source-fetch-config.constants';
import { highlightSourceFetchBodySchema } from '../schemas/highlight-source-fetch.schema';
import { HighlightSourceFetchConfigService } from '../services/highlight-source-fetch-config.service';

/** The paid fetch service's settings, for administrators. They work with the feature off. */
@UseGuards(PermissionGuard)
@RequirePermissions(Permission.ADMIN_HIGHLIGHTS_MANAGE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights/admin/source-fetch')
export class HighlightSourceFetchAdminController {
  constructor(private readonly config: HighlightSourceFetchConfigService) {}

  @Get()
  view(): Promise<HighlightAdminSourceFetchView> {
    return this.config.view();
  }

  @Put()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightSourceFetchBodySchema))
    body: HighlightAdminSourceFetchUpdateRequest,
  ): Promise<HighlightAdminSourceFetchView> {
    return this.config.update(user.id, body);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_SOURCE_FETCH_TEST_THROTTLE)
  test(): Promise<HighlightAdminSourceFetchTestResult> {
    return this.config.test();
  }
}
