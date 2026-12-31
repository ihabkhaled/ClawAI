import { Body, Controller, Delete, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission, UserRole } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { deepJobIdSchema } from '../dto/deep-job.dto';
import { type ReadDeepShareDto, readDeepShareSchema } from '../dto/deep-share.dto';
import { DeepShareService } from '../services/deep-share.service';
import type { DeepShareTakeDown } from '../types/deep-share.types';
import type { AuthenticatedUser } from '../../../common/types/auth.types';

/**
 * An administrator takes one public link down for good: by the job's id, or by the token of a reported link
 * (in the body, never in a URL). The answer says whether there was a link to remove.
 */
@Controller('research/deep/admin')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.RESEARCH_PROVIDERS_MANAGE)
export class DeepShareAdminController {
  constructor(private readonly shares: DeepShareService) {}

  @Delete('jobs/:id/share')
  stop(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<DeepShareTakeDown> {
    return this.shares.takeDownByJob(user.id, id);
  }

  @Post('shares/takedown')
  @HttpCode(HttpStatus.OK)
  takeDown(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(readDeepShareSchema)) dto: ReadDeepShareDto,
  ): Promise<DeepShareTakeDown> {
    return this.shares.takeDownByToken(user.id, dto.token);
  }
}
