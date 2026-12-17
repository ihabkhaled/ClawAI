import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type DeepAdminJobsQueryDto,
  deepAdminJobsQuerySchema,
  type DeepDashboardQueryDto,
  deepDashboardQuerySchema,
} from '../dto/deep-dashboard.dto';
import { DeepDashboardService } from '../services/deep-dashboard.service';
import type { DeepAdminJobsPage, DeepDashboardOverview } from '../types/deep-dashboard.types';

/**
 * Admin only and read only: every user's Deep research jobs as metadata (never a question, a report or a source).
 * The kill switch and the daily cap are edited where they already are, `PATCH research/deep/admin`.
 */
@Controller('research/deep/admin')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.RESEARCH_PROVIDERS_MANAGE)
export class DeepResearchDashboardController {
  constructor(private readonly dashboard: DeepDashboardService) {}

  @Get('dashboard')
  overview(
    @Query(new ZodValidationPipe(deepDashboardQuerySchema)) query: DeepDashboardQueryDto,
  ): Promise<DeepDashboardOverview> {
    return this.dashboard.overview(query);
  }

  @Get('jobs')
  jobs(
    @Query(new ZodValidationPipe(deepAdminJobsQuerySchema)) query: DeepAdminJobsQueryDto,
  ): Promise<DeepAdminJobsPage> {
    return this.dashboard.listJobs(query);
  }
}
