import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { Public } from '../../../app/decorators/public.decorator';
import { AuthRateLimit } from '../decorators/auth-rate-limit.decorator';
import { AuthRateLimitPolicy } from '../enums/auth-rate-limit-policy.enum';
import { WebSessionCsrfGuard } from '../guards/web-session-csrf.guard';
import { SessionRefreshActivityInterceptor } from '../interceptors/session-refresh-activity.interceptor';
import { AuthService } from '../services/auth.service';
import type { WebRefreshResult } from '../types/web-session.types';
import {
  clearWebRefreshCookie,
  readWebRefreshCookie,
  setWebRefreshCookie,
  toWebTokenPair,
} from '../utilities/web-refresh-cookie.utility';

/**
 * The web app's refresh and sign-out (ADR-279). The only credential is the
 * HttpOnly refresh cookie, so both routes are `@Public` (the access token may be
 * gone or expired) and both pass the CSRF guard. Neither ever returns the
 * refresh token. Other clients keep using `POST /auth/refresh` with a body.
 */
@Controller('auth/web-session')
@UseGuards(WebSessionCsrfGuard)
export class WebSessionController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('refresh')
  @AuthRateLimit(AuthRateLimitPolicy.WEB_SESSION_REFRESH)
  @UseInterceptors(SessionRefreshActivityInterceptor)
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<WebRefreshResult> {
    // A refusal leaves the cookie alone: another tab may have just replaced it with a new sign-in.
    const { tokens, persistent } = await this.authService.refreshWebSession(
      readWebRefreshCookie(request.headers.cookie),
    );
    setWebRefreshCookie(response, tokens, persistent);
    return { tokens: toWebTokenPair(tokens) };
  }

  @Public()
  @Post('logout')
  @AuthRateLimit(AuthRateLimitPolicy.WEB_SESSION_LOGOUT)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const refreshToken = readWebRefreshCookie(request.headers.cookie);
    if (refreshToken !== null) {
      await this.authService.logoutWebSession(refreshToken);
    }
    clearWebRefreshCookie(response);
  }
}
