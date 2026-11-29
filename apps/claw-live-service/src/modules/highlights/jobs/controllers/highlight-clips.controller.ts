import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightClipListResponse,
  type HighlightClipView,
  type HighlightUpdateClipRequest,
  Permission,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { highlightUpdateClipBodySchema } from '../dto/highlight-clip.dto';
import { highlightIdParamSchema } from '../dto/highlight-job.dto';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HighlightClipService } from '../services/highlight-clip.service';

/** The caller's own clips. Media tokens and downloads belong to the delivery module. */
@UseGuards(PermissionGuard)
@RequirePermissions(Permission.HIGHLIGHTS_USE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightClipsController {
  constructor(private readonly clips: HighlightClipService) {}

  @Get('jobs/:id/clips')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<HighlightClipListResponse> {
    return this.clips.list(user.id, jobId);
  }

  @Patch('clips/:id')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) clipId: string,
    @Body(new ZodValidationPipe(highlightUpdateClipBodySchema)) body: HighlightUpdateClipRequest,
  ): Promise<HighlightClipView> {
    return this.clips.update(user.id, clipId, body);
  }

  @Delete('clips/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) clipId: string,
  ): Promise<void> {
    return this.clips.remove(user.id, clipId);
  }
}
