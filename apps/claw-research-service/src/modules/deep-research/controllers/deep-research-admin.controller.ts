import { Body, Controller, Delete, Get, Param, Patch, Put } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  deepPlanSlugSchema,
  type UpdateDeepSettingsDto,
  updateDeepSettingsSchema,
  type UpsertDeepPlanDto,
  upsertDeepPlanSchema,
} from '../dto/deep-job-admin.dto';
import { DeepResearchSettingsService } from '../services/deep-research-settings.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { DeepJobAdminView } from '../types/deep-research.types';

/** Admin only: the background research switch, platform bounds and per-plan limits. */
@Controller('research/deep/admin')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.RESEARCH_PROVIDERS_MANAGE)
export class DeepResearchAdminController {
  constructor(private readonly settings: DeepResearchSettingsService) {}

  @Get()
  view(): Promise<DeepJobAdminView> {
    return this.settings.view();
  }

  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateDeepSettingsSchema)) dto: UpdateDeepSettingsDto,
  ): Promise<DeepJobAdminView> {
    return this.settings.update(dto, user.id);
  }

  @Put('plans/:planSlug')
  savePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('planSlug', new ZodValidationPipe(deepPlanSlugSchema)) planSlug: string,
    @Body(new ZodValidationPipe(upsertDeepPlanSchema)) dto: UpsertDeepPlanDto,
  ): Promise<DeepJobAdminView> {
    return this.settings.savePlan(planSlug, dto, user.id);
  }

  @Delete('plans/:planSlug')
  removePlan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('planSlug', new ZodValidationPipe(deepPlanSlugSchema)) planSlug: string,
  ): Promise<DeepJobAdminView> {
    return this.settings.removePlan(planSlug, user.id);
  }
}
