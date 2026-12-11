import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseFilters,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@claw/shared-auth';
import {
  type AuthenticatedUser,
  type HighlightClipEditRequest,
  type HighlightClipListResponse,
  type HighlightClipView,
  type HighlightUpdateClipRequest,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import {
  highlightClipEditBodySchema,
  highlightUpdateClipBodySchema,
} from '../dto/highlight-clip.dto';
import { highlightIdParamSchema } from '../dto/highlight-job.dto';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HighlightClipEditService } from '../services/highlight-clip-edit.service';
import { HighlightClipService } from '../services/highlight-clip.service';

/**
 * The caller's own clips: read, edit and delete stay open to their owner whatever their access is.
 * Media tokens and downloads belong to the delivery module.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightClipsController {
  constructor(
    private readonly clips: HighlightClipService,
    private readonly edits: HighlightClipEditService,
  ) {}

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

  /** A re-cut: new start and end, shape, framing, captions on or off. New work, so it is gated. */
  @Post('clips/:id/edits')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  edit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) clipId: string,
    @Body(new ZodValidationPipe(highlightClipEditBodySchema)) body: HighlightClipEditRequest,
  ): Promise<HighlightClipView> {
    return this.edits.request(user.id, clipId, body);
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
