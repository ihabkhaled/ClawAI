import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { Permission } from '@claw/shared-types';
import { RequirePermissions } from '../../../app/decorators/permissions.decorator';
import { Roles } from '../../../app/decorators/roles.decorator';
import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { UserRole } from '../../../common/enums';
import { type AuthenticatedUser } from '../../../common/types';
import { PlansService } from '../services/plans.service';
import { CreatePlanDto, createPlanSchema } from '../dto/create-plan.dto';
import { UpdatePlanDto, updatePlanSchema } from '../dto/update-plan.dto';
import {
  AssignPlanDto,
  assignPlanSchema,
  ReorderPlansDto,
  reorderPlansSchema,
  SetPlanModelAccessDto,
  setPlanModelAccessSchema,
} from '../dto/plan-misc.dto';
import { type PublishPlanPriceDto, publishPlanPriceSchema } from '../dto/plan-price.dto';
import { PlanCatalogService } from '../services/plan-catalog.service';
import { PlanIntervalPricingService } from '../services/plan-interval-pricing.service';
import {
  type SetPlanIntervalDiscountsDto,
  setPlanIntervalDiscountsSchema,
} from '../dto/plan-interval-discounts.dto';
import { type PlanIntervalPricingView } from '../types/plan-interval-pricing.types';
import {
  type AddTrialDaysResult,
  type PlanRetirementResult,
  type PlanView,
} from '../types/plans.types';
import { type AddTrialDaysDto, addTrialDaysSchema } from '../dto/plan-trial.dto';
import { type RetirePlanDto, retirePlanSchema } from '../dto/plan-retirement.dto';
import { type PlanPriceVersionView } from '../types/plan-catalog.types';

@Controller('admin/plans')
@Roles(UserRole.ADMIN)
// Plans, prices and user grants are a money surface: the ADMIN role enum alone is not enough.
@RequirePermissions(Permission.ADMIN_PLANS_MANAGE)
export class PlansController {
  constructor(
    private readonly plansService: PlansService,
    private readonly planCatalog: PlanCatalogService,
    private readonly intervalPricing: PlanIntervalPricingService,
  ) {}

  @Get()
  async list(): Promise<PlanView[]> {
    return this.plansService.listPlans();
  }

  @Get(':id')
  async getOne(@Param('id') id: string): Promise<PlanView> {
    return this.plansService.getPlan(id);
  }

  @Post()
  async create(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createPlanSchema)) dto: CreatePlanDto,
  ): Promise<PlanView> {
    return this.plansService.createPlan(dto, admin.id);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(updatePlanSchema)) dto: UpdatePlanDto,
  ): Promise<PlanView> {
    return this.plansService.updatePlan(id, dto, admin.id);
  }

  @Post(':id/activate')
  async activate(@Param('id') id: string): Promise<PlanView> {
    return this.plansService.activatePlan(id);
  }

  @Post(':id/deactivate')
  async deactivate(@Param('id') id: string): Promise<PlanView> {
    return this.plansService.deactivatePlan(id);
  }

  // Declared before @Delete(':id'): Nest matches routes in declaration order,
  // so a literal segment placed after a parameterised one is unreachable.
  @Delete('popular')
  async clearPopular(): Promise<PlanView[]> {
    return this.plansService.clearPopular();
  }

  @Delete(':id')
  async retire(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(retirePlanSchema)) dto: RetirePlanDto,
  ): Promise<PlanRetirementResult> {
    return this.plansService.retirePlan(id, dto.replacementPlanId);
  }

  @Post(':id/set-default')
  async setDefault(@Param('id') id: string): Promise<PlanView> {
    return this.plansService.setDefault(id);
  }

  @Post(':id/set-popular')
  async setPopular(@Param('id') id: string): Promise<PlanView> {
    return this.plansService.setPopular(id);
  }

  @Get(':id/price-versions')
  async listPriceVersions(@Param('id') id: string): Promise<PlanPriceVersionView[]> {
    return this.planCatalog.listPriceVersions(id);
  }

  @Post(':id/price-versions')
  async publishPrice(
    @Param('id') id: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(publishPlanPriceSchema)) dto: PublishPlanPriceDto,
  ): Promise<PlanPriceVersionView> {
    return this.planCatalog.publishPrice({
      planId: id,
      billingInterval: dto.billingInterval,
      currency: dto.currency,
      amountMinor: dto.amountMinor,
      createdByUserId: admin.id,
    });
  }

  @Get(':id/interval-pricing')
  async getIntervalPricing(@Param('id') id: string): Promise<PlanIntervalPricingView> {
    return this.intervalPricing.view(id);
  }

  @Put(':id/interval-discounts')
  async setIntervalDiscounts(
    @Param('id') id: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(setPlanIntervalDiscountsSchema)) dto: SetPlanIntervalDiscountsDto,
  ): Promise<PlanIntervalPricingView> {
    return this.intervalPricing.setDiscounts(id, dto, admin.id);
  }

  @Post('reorder')
  async reorder(
    @Body(new ZodValidationPipe(reorderPlansSchema)) dto: ReorderPlansDto,
  ): Promise<PlanView[]> {
    return this.plansService.reorder(dto.orderedIds);
  }

  @Put(':id/model-access')
  async setModelAccess(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(setPlanModelAccessSchema)) dto: SetPlanModelAccessDto,
  ): Promise<PlanView> {
    return this.plansService.setModelAccess(id, dto);
  }

  @Get(':id/users')
  async usersOnPlan(@Param('id') id: string): Promise<{ userIds: string[] }> {
    return this.plansService.listUsersOnPlan(id);
  }

  @Post('users/:userId/assign')
  async assignUser(
    @Param('userId') userId: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(assignPlanSchema)) dto: AssignPlanDto,
  ): Promise<PlanView> {
    return this.plansService.assignUserToPlan(
      userId,
      dto.planId,
      admin.id,
      dto.durationMonths,
      dto.grantReason,
      dto.durationDays,
    );
  }

  @Post('users/:userId/trial-days')
  async addTrialDays(
    @Param('userId') userId: string,
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(addTrialDaysSchema)) dto: AddTrialDaysDto,
  ): Promise<AddTrialDaysResult> {
    return this.plansService.extendUserTrial(userId, admin.id, dto.days, dto.reason);
  }
}
