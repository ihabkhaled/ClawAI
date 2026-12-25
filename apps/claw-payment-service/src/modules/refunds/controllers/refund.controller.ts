import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission, type RefundView } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type CreateRefundDto, createRefundSchema } from '../dto/refund.dto';
import { type RefundResolutionDto, refundResolutionSchema } from '../dto/refund-resolution.dto';
import { type GatewayRefundState } from '../enums/gateway-refund-state.enum';
import { type RefundResolutionOutcome } from '../enums/refund-resolution-outcome.enum';
import { RefundManager } from '../managers/refund.manager';
import { RefundQueryService } from '../services/refund-query.service';
import { RefundResolutionService } from '../services/refund-resolution.service';
import { type AdminRefundableTransaction } from '../types/refund.types';

@Controller('admin/billing/refunds')
@RequirePermissions(Permission.ADMIN_PLANS_MANAGE)
export class RefundController {
  constructor(
    private readonly refunds: RefundManager,
    private readonly queries: RefundQueryService,
    private readonly resolutions: RefundResolutionService,
  ) {}

  @Get('refundable-transactions')
  async listRefundableTransactions(): Promise<AdminRefundableTransaction[]> {
    return this.queries.listRefundableTransactions();
  }

  @Get(':refundId/gateway-state')
  async gatewayState(@Param('refundId') refundId: string): Promise<{ state: GatewayRefundState }> {
    return this.resolutions.gatewayState(refundId);
  }

  @Post(':refundId/resolution')
  @HttpCode(HttpStatus.OK)
  async resolve(
    @CurrentUser() admin: AuthenticatedUser,
    @Param('refundId') refundId: string,
    @Body(new ZodValidationPipe(refundResolutionSchema)) dto: RefundResolutionDto,
  ): Promise<{ refundId: string; outcome: RefundResolutionOutcome }> {
    return this.resolutions.resolve(refundId, admin.id, dto);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @CurrentUser() admin: AuthenticatedUser,
    @Body(new ZodValidationPipe(createRefundSchema)) dto: CreateRefundDto,
  ): Promise<RefundView> {
    return this.refunds.request({
      ...dto,
      requestedByUserId: admin.id,
    });
  }
}
