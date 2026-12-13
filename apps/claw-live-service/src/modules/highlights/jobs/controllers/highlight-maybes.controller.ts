import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseFilters,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@claw/shared-auth';
import {
  type AuthenticatedUser,
  type HighlightClipView,
  type HighlightMaybeListResponse,
  type HighlightPickMaybeRequest,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HIGHLIGHT_MAYBE_PICK_THROTTLE } from '../constants/highlight-maybe.constants';
import { highlightIdParamSchema } from '../dto/highlight-job.dto';
import { highlightPickMaybeBodySchema } from '../dto/highlight-maybe.dto';
import { HighlightMaybeService } from '../services/highlight-maybe.service';

/**
 * The maybe clips of the caller's own job (owner decision 8). Listing stays open to the owner; a
 * pick is new work and is gated inside its service. A foreign id is always a 404.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightMaybesController {
  constructor(private readonly maybes: HighlightMaybeService) {}

  @Get('jobs/:id/maybes')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<HighlightMaybeListResponse> {
    return this.maybes.list(user.id, jobId);
  }

  /** Renders this one moment as a clip. Answers 202: the clip is PENDING until its render ends. */
  @Post('jobs/:id/maybes/:candidateId/pick')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(HIGHLIGHT_MAYBE_PICK_THROTTLE)
  pick(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
    @Param('candidateId', new ZodValidationPipe(highlightIdParamSchema)) candidateId: string,
    @Body(new ZodValidationPipe(highlightPickMaybeBodySchema)) body: HighlightPickMaybeRequest,
  ): Promise<HighlightClipView> {
    return this.maybes.pick(user.id, jobId, candidateId, body);
  }
}
