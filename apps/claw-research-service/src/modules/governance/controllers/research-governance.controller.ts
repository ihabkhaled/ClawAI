import { Body, Controller, Delete, Get, Param, Patch, Put, Query } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type ResearchCostQueryDto, researchCostQuerySchema } from '../dto/research-cost-query.dto';
import {
  researchPlanSlugSchema,
  type UpsertResearchPlanLimitDto,
  upsertResearchPlanLimitSchema,
} from '../dto/research-plan-limit.dto';
import {
  type UpdateResearchGovernanceDto,
  updateResearchGovernanceSchema,
} from '../dto/update-research-governance.dto';
import { ResearchCostReportService } from '../services/research-cost-report.service';
import { ResearchGovernanceSettingsService } from '../services/research-governance-settings.service';
import { ResearchProviderHealthReportService } from '../services/research-provider-health-report.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type {
  CostReport,
  GovernanceView,
  ProviderHealthReport,
} from '../types/research-governance.types';

/**
 * Admin only: research depth and budgets (database settings, no deploy), what
 * research cost per user and per Thread, and search provider health.
 */
@Controller('research/governance')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.RESEARCH_PROVIDERS_MANAGE)
export class ResearchGovernanceController {
  constructor(
    private readonly settings: ResearchGovernanceSettingsService,
    private readonly costs: ResearchCostReportService,
    private readonly health: ResearchProviderHealthReportService,
  ) {}

  @Get()
  view(): Promise<GovernanceView> {
    return this.settings.view();
  }

  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateResearchGovernanceSchema)) dto: UpdateResearchGovernanceDto,
  ): Promise<GovernanceView> {
    return this.settings.update(dto, user.id);
  }

  @Put('plans/:planSlug')
  savePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('planSlug', new ZodValidationPipe(researchPlanSlugSchema)) planSlug: string,
    @Body(new ZodValidationPipe(upsertResearchPlanLimitSchema)) dto: UpsertResearchPlanLimitDto,
  ): Promise<GovernanceView> {
    return this.settings.savePlan(planSlug, dto, user.id);
  }

  @Delete('plans/:planSlug')
  removePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('planSlug', new ZodValidationPipe(researchPlanSlugSchema)) planSlug: string,
  ): Promise<GovernanceView> {
    return this.settings.removePlan(planSlug, user.id);
  }

  @Get('costs')
  costReport(
    @Query(new ZodValidationPipe(researchCostQuerySchema)) query: ResearchCostQueryDto,
  ): Promise<CostReport> {
    return this.costs.report(query);
  }

  @Get('provider-health')
  providerHealth(): Promise<ProviderHealthReport> {
    return this.health.report();
  }
}
