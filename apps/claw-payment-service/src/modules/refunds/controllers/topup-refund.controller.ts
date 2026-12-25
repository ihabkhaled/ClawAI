import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type PaginatedResult, Permission } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type TopupTransactionsQueryDto,
  topupTransactionsQuerySchema,
} from '../dto/topup-refund-query.dto';
import { TopupRefundQueryService } from '../services/topup-refund-query.service';
import { type AdminTopupTransaction } from '../types/topup-refund.types';

/** Read only: the hand refund itself stays on `RefundController`. */
@Controller('admin/billing/refunds')
@RequirePermissions(Permission.ADMIN_PLANS_MANAGE)
export class TopupRefundController {
  constructor(private readonly queries: TopupRefundQueryService) {}

  @Get('topup-transactions')
  async listTopupTransactions(
    @Query(new ZodValidationPipe(topupTransactionsQuerySchema)) query: TopupTransactionsQueryDto,
  ): Promise<PaginatedResult<AdminTopupTransaction>> {
    return this.queries.listTopupTransactions(query);
  }
}
