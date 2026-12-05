import {
  Body,
  Controller,
  Delete,
  Get,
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
  type HighlightYoutubeAccountsResponse,
  type HighlightYoutubeAccountView,
  type HighlightYoutubeOauthCompleteRequest,
  type HighlightYoutubeOauthStartRequest,
  type HighlightYoutubeOauthStartResponse,
  type HighlightYoutubeVideosResponse,
} from '@claw/shared-types';
import { Throttle } from '@nestjs/throttler';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import {
  HIGHLIGHT_OAUTH_THROTTLE,
  HIGHLIGHT_OWN_VIDEOS_THROTTLE,
} from '../constants/highlight-youtube.constants';
import {
  highlightOauthCompleteBodySchema,
  highlightOauthStartBodySchema,
  highlightOwnVideosQuerySchema,
  highlightPathIdSchema,
} from '../dto/highlight-youtube.dto';
import { HighlightOwnVideosService } from '../services/highlight-own-videos.service';
import { HighlightYoutubeAccountService } from '../services/highlight-youtube-account.service';
import { HighlightYoutubeConnectService } from '../services/highlight-youtube-connect.service';

/**
 * The caller's own YouTube channels. The browser never receives a Google token. Connecting is new
 * work (gated in its service); listing and disconnecting are always open to the owner.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights/youtube')
export class HighlightYoutubeAccountsController {
  constructor(
    private readonly accounts: HighlightYoutubeAccountService,
    private readonly connection: HighlightYoutubeConnectService,
    private readonly videos: HighlightOwnVideosService,
  ) {}

  @Get('accounts')
  list(@CurrentUser() user: AuthenticatedUser): Promise<HighlightYoutubeAccountsResponse> {
    return this.accounts.list(user.id);
  }

  /** The channel's own uploads for the wizard's picker (ADR-260): new work, owner-scoped, never stored. */
  @Get('videos')
  @Throttle(HIGHLIGHT_OWN_VIDEOS_THROTTLE)
  ownVideos(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(highlightOwnVideosQuerySchema))
    query: { accountId?: string; cursor?: string },
  ): Promise<HighlightYoutubeVideosResponse> {
    return this.videos.list(user.id, query.accountId ?? null, query.cursor ?? null);
  }

  /** The channel's finished live streams for the same picker (ADR-260 amendment). Same rules. */
  @Get('live-streams')
  @Throttle(HIGHLIGHT_OWN_VIDEOS_THROTTLE)
  ownLiveStreams(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(highlightOwnVideosQuerySchema))
    query: { accountId?: string; cursor?: string },
  ): Promise<HighlightYoutubeVideosResponse> {
    return this.videos.listLiveStreams(user.id, query.accountId ?? null, query.cursor ?? null);
  }

  @Post('oauth/start')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_OAUTH_THROTTLE)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightOauthStartBodySchema))
    body: HighlightYoutubeOauthStartRequest,
  ): Promise<HighlightYoutubeOauthStartResponse> {
    return this.connection.start(user.id, body);
  }

  @Post('oauth/complete')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_OAUTH_THROTTLE)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightOauthCompleteBodySchema))
    body: HighlightYoutubeOauthCompleteRequest,
  ): Promise<HighlightYoutubeAccountView> {
    return this.connection.complete(user.id, body);
  }

  @Delete('accounts/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) accountId: string,
  ): Promise<void> {
    return this.accounts.disconnect(user.id, accountId);
  }
}
