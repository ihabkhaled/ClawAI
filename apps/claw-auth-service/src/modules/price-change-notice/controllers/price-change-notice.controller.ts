import { Controller, Get } from '@nestjs/common';
import { Permission } from '@claw/shared-types';

import { RequirePermissions } from '../../../app/decorators/permissions.decorator';
import { Roles } from '../../../app/decorators/roles.decorator';
import { UserRole } from '../../../common/enums';
import { PriceChangeNoticeService } from '../services/price-change-notice.service';
import type { PriceChangeNoticeStatusView } from '../types/price-change-notice.types';

/** Read only: what the price change mail would do now. An admin reads it before switching the mail on. */
@Controller('admin/plans/price-change-notice')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.ADMIN_PLANS_MANAGE)
export class PriceChangeNoticeController {
  constructor(private readonly notices: PriceChangeNoticeService) {}

  @Get('status')
  status(): Promise<PriceChangeNoticeStatusView> {
    return this.notices.status(new Date());
  }
}
