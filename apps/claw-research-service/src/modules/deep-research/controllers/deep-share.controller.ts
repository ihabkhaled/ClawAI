import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { DEEP_SHARE_CACHE_CONTROL } from '../constants/deep-share.constants';
import { deepJobIdSchema } from '../dto/deep-job.dto';
import { type CreateDeepShareDto, createDeepShareSchema } from '../dto/deep-share.dto';
import { DeepShareService } from '../services/deep-share.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { DeepShareCreated, DeepShareStatus } from '../types/deep-share.types';

/**
 * The owner's side of a job's private link. Another user's job is a 404. Making one needs the research permission;
 * seeing and stopping one's own never does, so a role change cannot leave a page up that nobody may take down.
 */
@Controller('research/deep/jobs/:id/share')
export class DeepShareController {
  constructor(private readonly shares: DeepShareService) {}

  @Get()
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<DeepShareStatus> {
    return this.shares.status(user.id, id);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.RESEARCH_USE)
  @Header('Cache-Control', DEEP_SHARE_CACHE_CONTROL)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(createDeepShareSchema)) dto: CreateDeepShareDto,
  ): Promise<DeepShareCreated> {
    return this.shares.create(user.id, id, dto.expiresInHours);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  stop(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<void> {
    return this.shares.stop(user.id, id);
  }
}
