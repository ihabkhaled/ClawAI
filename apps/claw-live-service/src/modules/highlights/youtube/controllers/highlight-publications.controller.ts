import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightPublicationListResponse,
  type HighlightPublicationView,
  type HighlightPublicationVisibilityRequest,
  type HighlightRetryPublicationRequest,
  Permission,
} from '@claw/shared-types';
import { Throttle } from '@nestjs/throttler';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HIGHLIGHT_PUBLISH_THROTTLE } from '../constants/highlight-youtube.constants';
import {
  highlightJobPublicationBodySchema,
  highlightPathIdSchema,
  highlightPublicationBodySchema,
  highlightRetryBodySchema,
  highlightVisibilityBodySchema,
} from '../dto/highlight-youtube.dto';
import { HighlightPublicationControlService } from '../services/highlight-publication-control.service';
import { HighlightPublicationCreateService } from '../services/highlight-publication-create.service';
import type {
  HighlightJobPublicationBody,
  HighlightPublicationBody,
} from '../types/highlight-publication.types';

/** The caller's own uploads. Another user's clip, job or publication is a 404. */
@UseGuards(PermissionGuard)
@RequirePermissions(Permission.HIGHLIGHTS_USE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightPublicationsController {
  constructor(
    private readonly creation: HighlightPublicationCreateService,
    private readonly control: HighlightPublicationControlService,
  ) {}

  @Post('clips/:id/publications')
  @Throttle(HIGHLIGHT_PUBLISH_THROTTLE)
  publishClip(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) clipId: string,
    @Body(new ZodValidationPipe(highlightPublicationBodySchema)) body: HighlightPublicationBody,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<HighlightPublicationListResponse> {
    return this.creation.forClip({ userId: user.id, clipId, body, idempotencyKey });
  }

  @Post('jobs/:id/publications')
  @Throttle(HIGHLIGHT_PUBLISH_THROTTLE)
  publishJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) jobId: string,
    @Body(new ZodValidationPipe(highlightJobPublicationBodySchema))
    body: HighlightJobPublicationBody,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<HighlightPublicationListResponse> {
    return this.creation.forJob({ userId: user.id, jobId, body, idempotencyKey });
  }

  @Post('publications/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) publicationId: string,
  ): Promise<HighlightPublicationView> {
    return this.control.cancel(user.id, publicationId);
  }

  @Post('publications/:id/retry')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_PUBLISH_THROTTLE)
  retry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) publicationId: string,
    @Body(new ZodValidationPipe(highlightRetryBodySchema)) body: HighlightRetryPublicationRequest,
  ): Promise<HighlightPublicationView> {
    return this.control.retry(user.id, publicationId, body);
  }

  @Post('publications/:id/visibility')
  @HttpCode(HttpStatus.OK)
  visibility(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) publicationId: string,
    @Body(new ZodValidationPipe(highlightVisibilityBodySchema))
    body: HighlightPublicationVisibilityRequest,
  ): Promise<HighlightPublicationView> {
    return this.control.changeVisibility(user.id, publicationId, body.visibility);
  }
}
