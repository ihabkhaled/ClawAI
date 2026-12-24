import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission } from '@claw/shared-types';
import { type Response } from 'express';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { OAUTH_COOKIE_OPTIONS, OAUTH_THROTTLE } from '../../oauth/constants/oauth.constants';
import { CONNECT_CACHE_CONTROL } from '../constants/connect-requests.constants';
import {
  type ConnectDecisionBody,
  connectDecisionBodySchema,
  type ConnectListQuery,
  connectListQuerySchema,
  connectRequestIdSchema,
} from '../dto/connect-request.dto';
import { ConnectRequestsService } from '../services/connect-requests.service';
import type {
  ConnectClientTiming,
  ConnectDecisionView,
  ConnectRequestView,
} from '../types/connect-request.types';

const REQUEST_ID_PIPE = new ZodValidationPipe(connectRequestIdSchema);

/**
 * The browser's side of the "connect first" card, for the JWT user only. Every answer is
 * `private, no-store`. The owner is always the JWT user: another user's request id is a 404.
 */
@Controller('plugins/connect-requests')
export class ConnectRequestsController {
  constructor(private readonly service: ConnectRequestsService) {}

  /** The open cards (optionally of one conversation): how the card comes back after a reload. */
  @Get()
  @RequirePermissions(Permission.PLUGINS_USE)
  @Header('Cache-Control', CONNECT_CACHE_CONTROL)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(connectListQuerySchema)) query: ConnectListQuery,
  ): Promise<ConnectRequestView[]> {
    return this.service.listPending(user.id, query.conversationId);
  }

  /** When to ask again and how long a finished card stays: admin settings. Declared before ':id'. */
  @Get('timing')
  @RequirePermissions(Permission.PLUGINS_USE)
  @Header('Cache-Control', CONNECT_CACHE_CONTROL)
  timing(): Promise<ConnectClientTiming> {
    return this.service.clientTiming();
  }

  @Get(':id')
  @RequirePermissions(Permission.PLUGINS_USE)
  @Header('Cache-Control', CONNECT_CACHE_CONTROL)
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', REQUEST_ID_PIPE) id: string,
  ): Promise<ConnectRequestView> {
    return this.service.get(user.id, id);
  }

  /**
   * Connect, Not now, or Do not suggest again. Connect installs the platform when needed and, for a
   * provider sign-in, answers with the address to open in a new tab; the cookie that binds the callback to
   * THIS browser is set here, exactly as the plugins page's own sign-in start does.
   */
  @Post(':id/decision')
  @HttpCode(200)
  @Throttle({ default: OAUTH_THROTTLE })
  @RequirePermissions(Permission.PLUGINS_INSTALL)
  @Header('Cache-Control', CONNECT_CACHE_CONTROL)
  async decide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', REQUEST_ID_PIPE) id: string,
    @Body(new ZodValidationPipe(connectDecisionBodySchema)) body: ConnectDecisionBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ConnectDecisionView> {
    const { view, signIn } = await this.service.decide(user.id, id, body);
    if (signIn !== undefined) {
      response.cookie(signIn.cookie.name, signIn.cookie.value, {
        ...OAUTH_COOKIE_OPTIONS,
        maxAge: signIn.cookie.maxAgeMs,
      });
    }
    return view;
  }
}
