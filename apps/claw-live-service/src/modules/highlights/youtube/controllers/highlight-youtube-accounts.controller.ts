import {
  Body,
  Controller,
  Delete,
  Get,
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
  type HighlightYoutubeAccountsResponse,
  type HighlightYoutubeAccountView,
  type HighlightYoutubeOauthCompleteRequest,
  type HighlightYoutubeOauthStartRequest,
  type HighlightYoutubeOauthStartResponse,
  Permission,
} from '@claw/shared-types';
import { Throttle } from '@nestjs/throttler';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HIGHLIGHT_OAUTH_THROTTLE } from '../constants/highlight-youtube.constants';
import {
  highlightOauthCompleteBodySchema,
  highlightOauthStartBodySchema,
  highlightPathIdSchema,
} from '../dto/highlight-youtube.dto';
import { HighlightYoutubeAccountService } from '../services/highlight-youtube-account.service';
import { HighlightYoutubeConnectService } from '../services/highlight-youtube-connect.service';

/** The caller's own YouTube channels. The browser never receives a Google token. */
@UseGuards(PermissionGuard)
@RequirePermissions(Permission.HIGHLIGHTS_USE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights/youtube')
export class HighlightYoutubeAccountsController {
  constructor(
    private readonly accounts: HighlightYoutubeAccountService,
    private readonly connection: HighlightYoutubeConnectService,
  ) {}

  @Get('accounts')
  list(@CurrentUser() user: AuthenticatedUser): Promise<HighlightYoutubeAccountsResponse> {
    return this.accounts.list(user.id);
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
