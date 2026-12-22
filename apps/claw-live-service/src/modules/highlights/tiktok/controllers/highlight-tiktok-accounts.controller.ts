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
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import {
  type AuthenticatedUser,
  type HighlightTiktokAccountsResponse,
  type HighlightTiktokAccountView,
  type HighlightTiktokCreatorInfoResponse,
  type HighlightTiktokOauthCompleteRequest,
  type HighlightTiktokOauthStartResponse,
} from '@claw/shared-types';
import { Throttle } from '@nestjs/throttler';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { highlightPathIdSchema } from '../../youtube/dto/highlight-youtube.dto';
import {
  HIGHLIGHT_TIKTOK_CREATOR_THROTTLE,
  HIGHLIGHT_TIKTOK_OAUTH_THROTTLE,
} from '../constants/highlight-tiktok.constants';
import { highlightTiktokOauthCompleteBodySchema } from '../dto/highlight-tiktok.dto';
import { HighlightTiktokAccountService } from '../services/highlight-tiktok-account.service';
import { HighlightTiktokConnectService } from '../services/highlight-tiktok-connect.service';

/**
 * The caller's own TikTok accounts. The browser never receives a TikTok token. Connecting and
 * creator info are new work (gated in their services); listing and disconnecting are always open
 * to the owner.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights/tiktok')
export class HighlightTiktokAccountsController {
  constructor(
    private readonly accounts: HighlightTiktokAccountService,
    private readonly connection: HighlightTiktokConnectService,
  ) {}

  @Get('accounts')
  list(@CurrentUser() user: AuthenticatedUser): Promise<HighlightTiktokAccountsResponse> {
    return this.accounts.list(user.id);
  }

  @Get('accounts/:id/creator-info')
  @Throttle(HIGHLIGHT_TIKTOK_CREATOR_THROTTLE)
  creatorInfo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightPathIdSchema)) accountId: string,
  ): Promise<HighlightTiktokCreatorInfoResponse> {
    return this.accounts.creatorInfo(user.id, accountId);
  }

  @Post('oauth/start')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_TIKTOK_OAUTH_THROTTLE)
  start(@CurrentUser() user: AuthenticatedUser): Promise<HighlightTiktokOauthStartResponse> {
    return this.connection.start(user.id);
  }

  @Post('oauth/complete')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_TIKTOK_OAUTH_THROTTLE)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightTiktokOauthCompleteBodySchema))
    body: HighlightTiktokOauthCompleteRequest,
  ): Promise<HighlightTiktokAccountView> {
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
