import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { Public } from '../../../app/decorators/public.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { AuthenticatedUser } from '../../../common/types';
import {
  type VscodeAuthorizationExchangeDto,
  vscodeAuthorizationExchangeSchema,
  type VscodeAuthorizationInitDto,
  vscodeAuthorizationInitSchema,
  type VscodeAuthorizationRequestDto,
  vscodeAuthorizationRequestSchema,
} from '../dto/vscode-authorization.dto';
import { resolveSessionOrigin } from '../utilities/session-origin.utility';
import { assertNotWebPageRequest } from '../utilities/web-session-request.utility';
import { VscodeAuthorizationService } from '../services/vscode-authorization.service';
import { AuthRateLimit } from '../decorators/auth-rate-limit.decorator';
import { AuthRateLimitPolicy } from '../enums/auth-rate-limit-policy.enum';
import type {
  VscodeAuthorizationApproval,
  VscodeAuthorizationDetails,
  VscodeAuthorizationExchangeResult,
  VscodeAuthorizationInitResult,
} from '../types/vscode-authorization.types';

@Controller('auth/vscode')
export class VscodeAuthorizationController {
  constructor(private readonly authorization: VscodeAuthorizationService) {}

  @Public()
  @Post('authorize/init')
  @AuthRateLimit(AuthRateLimitPolicy.VSCODE_AUTHORIZE_INIT)
  @HttpCode(HttpStatus.CREATED)
  async initialize(
    @Body(new ZodValidationPipe(vscodeAuthorizationInitSchema)) dto: VscodeAuthorizationInitDto,
  ): Promise<VscodeAuthorizationInitResult> {
    return this.authorization.initialize(dto);
  }

  @Post('authorize/details')
  @HttpCode(HttpStatus.OK)
  async details(
    @Body(new ZodValidationPipe(vscodeAuthorizationRequestSchema))
    dto: VscodeAuthorizationRequestDto,
  ): Promise<VscodeAuthorizationDetails> {
    return this.authorization.details(dto.requestId);
  }

  @Post('authorize/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Body(new ZodValidationPipe(vscodeAuthorizationRequestSchema))
    dto: VscodeAuthorizationRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VscodeAuthorizationApproval> {
    // The approving session's app (a CLI approves with its own password session).
    return this.authorization.approve(dto.requestId, user.id, user.clientSurface);
  }

  @Public()
  @Post('authorize/exchange')
  @AuthRateLimit(AuthRateLimitPolicy.VSCODE_AUTHORIZE_EXCHANGE)
  @HttpCode(HttpStatus.OK)
  async exchange(
    @Body(new ZodValidationPipe(vscodeAuthorizationExchangeSchema))
    dto: VscodeAuthorizationExchangeDto,
    @Req() request: Request,
  ): Promise<VscodeAuthorizationExchangeResult> {
    // The reply carries a refresh token: only the extension host or the CLI may read it.
    assertNotWebPageRequest(request.headers);
    const origin = await resolveSessionOrigin(request.headers, request.socket.remoteAddress);
    return this.authorization.exchange(dto.code, dto.codeVerifier, origin);
  }
}
