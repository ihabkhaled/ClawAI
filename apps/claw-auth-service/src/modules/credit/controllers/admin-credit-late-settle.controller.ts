import { Controller, Get, Query } from '@nestjs/common';
import { Permission } from '@claw/shared-types';

import { RequirePermissions } from '../../../app/decorators/permissions.decorator';
import { Roles } from '../../../app/decorators/roles.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { UserRole } from '../../../common/enums';
import {
  type CreditLateSettleQueryDto,
  creditLateSettleQuerySchema,
} from '../dto/credit-late-settle.dto';
import { CreditLateSettleService } from '../services/credit-late-settle.service';
import { type CreditLateSettleView } from '../types/credit-late-settle.types';

/**
 * Settles that came after their hold was given back, with what each charged and what the wallet
 * could not cover (state SHORT). Read only.
 */
@Controller('admin/credit/late-settles')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.ADMIN_CREDIT_MANAGE)
export class AdminCreditLateSettleController {
  constructor(private readonly lateSettles: CreditLateSettleService) {}

  @Get()
  async list(
    @Query(new ZodValidationPipe(creditLateSettleQuerySchema)) query: CreditLateSettleQueryDto,
  ): Promise<CreditLateSettleView[]> {
    return this.lateSettles.list(query.state);
  }
}
