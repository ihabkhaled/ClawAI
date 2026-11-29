import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission } from '@claw/shared-types';
import { Controller, Get, Param, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { highlightStreamJobIdSchema } from '../dto/highlight-stream-param.dto';
import { HighlightSseManager } from '../managers/highlight-sse.manager';

@UseGuards(PermissionGuard)
@RequirePermissions(Permission.HIGHLIGHTS_USE)
@Controller('highlights/jobs')
export class HighlightStreamController {
  constructor(private readonly sse: HighlightSseManager) {}

  /** SSE: a `job.snapshot` first, then the job's frames. */
  @Get(':id/stream')
  async stream(
    @Param('id', new ZodValidationPipe(highlightStreamJobIdSchema)) jobId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() response: Response,
  ): Promise<void> {
    await this.sse.stream({ jobId, userId: user.id }, response);
  }
}
