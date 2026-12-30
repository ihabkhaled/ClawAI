import { Body, Controller, Get, Param, Put, Query } from '@nestjs/common';
import { Permission } from '@claw/shared-types';

import { RequirePermissions } from '../../../app/decorators/permissions.decorator';
import { Roles } from '../../../app/decorators/roles.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { UserRole } from '../../../common/enums';
import {
  type AffordabilityOverridesDto,
  affordabilityOverridesSchema,
  type AffordabilityPreviewDto,
  affordabilityPreviewSchema,
} from '../dto/plan-affordability.dto';
import { PlanAffordabilityService } from '../services/plan-affordability.service';
import { type AffordabilityPreview } from '../types/plan-affordability.types';

@Controller('admin/plan-model-affordability')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.ADMIN_PLANS_MANAGE)
export class PlanAffordabilityController {
  constructor(private readonly affordability: PlanAffordabilityService) {}

  @Get()
  async preview(
    @Query(new ZodValidationPipe(affordabilityPreviewSchema)) query: AffordabilityPreviewDto,
  ): Promise<AffordabilityPreview> {
    return this.affordability.preview(query);
  }

  @Put(':planId/overrides')
  async saveOverrides(
    @Param('planId') planId: string,
    @Body(new ZodValidationPipe(affordabilityOverridesSchema)) dto: AffordabilityOverridesDto,
  ): Promise<void> {
    await this.affordability.saveOverrides(planId, dto);
  }
}
