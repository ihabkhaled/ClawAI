import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { Roles } from '@claw/shared-auth';
import { Permission, UserRole } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { ProviderTryResult } from '../../search/types/search-provider-admin.types';
import type { ProviderHealthResult } from '../../search/types/search.types';
import { type TryProviderDto, tryProviderSchema } from '../dto/try-provider.dto';
import { ProviderTryService } from '../services/provider-try.service';

/**
 * The admin Try and Test of a provider row. Admins only. A paid vendor row is read with a safe sample under its own
 * tiny cap (see `ProviderTryService`); this is the only way an admin spends vendor money outside a Deep research job.
 */
@Controller('research/search-providers')
export class SearchProviderTryController {
  constructor(private readonly service: ProviderTryService) {}

  @Post(':id/try')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  @HttpCode(HttpStatus.OK)
  tryOut(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(tryProviderSchema)) body: TryProviderDto,
  ): Promise<ProviderTryResult> {
    return this.service.tryOut(id, body.sample);
  }

  @Post(':id/test')
  @Roles(UserRole.ADMIN)
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  @HttpCode(HttpStatus.OK)
  test(@Param('id') id: string): Promise<ProviderHealthResult> {
    return this.service.test(id);
  }
}
