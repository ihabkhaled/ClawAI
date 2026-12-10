import { Controller, Get, Header, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission } from '@claw/shared-types';
import { type Request, type Response } from 'express';

import { OAuthOwnerKind } from '../../../common/enums/oauth-owner-kind.enum';
import { INSTALL_ID_PIPE } from '../../installs/constants/install-pipes.constants';
import { SERVER_ID_PIPE } from '../../mcp-servers/constants/server-pipes.constants';
import {
  OAUTH_CACHE_CONTROL,
  OAUTH_COOKIE_OPTIONS,
  OAUTH_COOKIE_PATH,
  OAUTH_THROTTLE,
} from '../constants/oauth.constants';
import { OAuthSignInService } from '../services/oauth-sign-in.service';
import { type OAuthOwner, type OAuthStartResponse } from '../types/oauth.types';

/**
 * OAuth sign-in for an installed plugin or one of the user's own MCP servers. Starting needs the JWT
 * user; the callback is the provider's browser redirect, so it carries no JWT and is trusted only
 * through the state and the cookie set at the start.
 */
@Controller('plugins')
export class OAuthController {
  constructor(private readonly signIn: OAuthSignInService) {}

  @Post('installs/:id/oauth/start')
  @HttpCode(200)
  @Throttle({ default: OAUTH_THROTTLE })
  @RequirePermissions(Permission.PLUGINS_INSTALL)
  @Header('Cache-Control', OAUTH_CACHE_CONTROL)
  startForInstall(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', INSTALL_ID_PIPE) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<OAuthStartResponse> {
    return this.start({ kind: OAuthOwnerKind.INSTALL, userId: user.id, id }, response);
  }

  @Post('servers/:id/oauth/start')
  @HttpCode(200)
  @Throttle({ default: OAUTH_THROTTLE })
  @RequirePermissions(Permission.PLUGINS_MANAGE_OWN_SERVERS)
  @Header('Cache-Control', OAUTH_CACHE_CONTROL)
  startForServer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', SERVER_ID_PIPE) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<OAuthStartResponse> {
    return this.start({ kind: OAuthOwnerKind.SERVER, userId: user.id, id }, response);
  }

  @Get('oauth/callback')
  @Public()
  @Throttle({ default: OAUTH_THROTTLE })
  async callback(
    @Query() query: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const outcome = await this.signIn.complete(query, request.headers.cookie);
    response.setHeader('Cache-Control', OAUTH_CACHE_CONTROL);
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (outcome.clearCookie !== null) {
      response.clearCookie(outcome.clearCookie, { path: OAUTH_COOKIE_PATH });
    }
    response.redirect(302, outcome.redirectTo);
  }

  private async start(owner: OAuthOwner, response: Response): Promise<OAuthStartResponse> {
    const { authorizeUrl, expiresAt, cookie } = await this.signIn.start(owner);
    response.cookie(cookie.name, cookie.value, {
      ...OAUTH_COOKIE_OPTIONS,
      maxAge: cookie.maxAgeMs,
    });
    return { authorizeUrl, expiresAt };
  }
}
