import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightAdminJobListResponse,
  type HighlightAdminJobView,
  type HighlightAdminOverview,
  Permission,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import {
  highlightIdParamSchema,
  highlightJobListQuerySchema,
} from '../../jobs/dto/highlight-job.dto';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import type { HighlightJobListQuery } from '../../jobs/types/highlight-job-requests.types';
import { HighlightAdminService } from '../services/highlight-admin.service';

@UseGuards(PermissionGuard)
@RequirePermissions(Permission.ADMIN_HIGHLIGHTS_MANAGE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights/admin')
export class HighlightAdminController {
  constructor(private readonly admin: HighlightAdminService) {}

  @Get('overview')
  overview(): Promise<HighlightAdminOverview> {
    return this.admin.overview();
  }

  @Get('jobs')
  jobs(
    @Query(new ZodValidationPipe(highlightJobListQuerySchema)) query: HighlightJobListQuery,
  ): Promise<HighlightAdminJobListResponse> {
    return this.admin.jobs(query);
  }

  @Post('jobs/:id/stop')
  @HttpCode(HttpStatus.OK)
  stop(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<HighlightAdminJobView> {
    return this.admin.stop(user.id, jobId);
  }
}
