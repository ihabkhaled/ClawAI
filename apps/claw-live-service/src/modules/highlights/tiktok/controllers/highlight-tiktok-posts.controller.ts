import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseFilters,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import {
  type AuthenticatedUser,
  type HighlightTiktokPostListResponse,
  type HighlightTiktokPostView,
} from '@claw/shared-types';
import { Throttle } from '@nestjs/throttler';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { highlightPathIdSchema } from '../../youtube/dto/highlight-youtube.dto';
import { HIGHLIGHT_TIKTOK_PUBLISH_THROTTLE } from '../constants/highlight-tiktok.constants';
import {
  highlightTiktokPostsBodySchema,
  highlightTiktokPostsQuerySchema,
} from '../dto/highlight-tiktok.dto';
import { HighlightTiktokPostService } from '../services/highlight-tiktok-post.service';
import type { HighlightCreateTiktokPostsBody } from '../types/highlight-tiktok.types';

/**
 * The caller's own TikTok posts. Another user's job, account or post is a 404. Posting is new work
 * (gated in the service); listing and cancelling are always open to the owner.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightTiktokPostsController {
  constructor(private readonly posts: HighlightTiktokPostService) {}

  @Post('jobs/:id/tiktok/posts')
  @Throttle(HIGHLIGHT_TIKTOK_PUBLISH_THROTTLE)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) jobId: string,
    @Body(new ZodValidationPipe(highlightTiktokPostsBodySchema))
    body: HighlightCreateTiktokPostsBody,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<HighlightTiktokPostListResponse> {
    return this.posts.create({ userId: user.id, jobId, body, idempotencyKey });
  }

  @Get('tiktok/posts')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(highlightTiktokPostsQuerySchema)) query: { jobId?: string },
  ): Promise<HighlightTiktokPostListResponse> {
    return this.posts.list(user.id, query.jobId);
  }

  @Post('tiktok/posts/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) postId: string,
  ): Promise<HighlightTiktokPostView> {
    return this.posts.cancel(user.id, postId);
  }
}
