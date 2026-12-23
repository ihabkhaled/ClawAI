import { Body, Controller, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { CONNECT_CACHE_CONTROL } from '../constants/connect-requests.constants';
import {
  type ConnectCreateBody,
  connectCreateBodySchema,
  connectRequestIdSchema,
  type ConnectWaitBody,
  connectWaitBodySchema,
  type PlatformCandidatesBody,
  platformCandidatesBodySchema,
} from '../dto/connect-request.dto';
import { PlatformCandidatesManager } from '../managers/platform-candidates.manager';
import { ConnectRequestsService } from '../services/connect-requests.service';
import type {
  ConnectCreateView,
  ConnectRequestView,
  PlatformCandidatesView,
} from '../types/connect-request.types';

/**
 * chat-service's side (service token, owner in the body, every lookup scoped by it): the platforms a
 * message may need, raising the connect card, and waiting (bounded) for its answer. Not routed by nginx.
 */
@Controller('internal/plugins')
@Public()
@UseGuards(ServiceTokenGuard)
export class InternalConnectRequestsController {
  constructor(
    private readonly service: ConnectRequestsService,
    private readonly candidates: PlatformCandidatesManager,
  ) {}

  @Post('platforms/candidates')
  @HttpCode(200)
  @Header('Cache-Control', CONNECT_CACHE_CONTROL)
  list(
    @Body(new ZodValidationPipe(platformCandidatesBodySchema)) body: PlatformCandidatesBody,
  ): Promise<PlatformCandidatesView> {
    return this.candidates.list(body.userId, body.conversationId);
  }

  @Post('connect-requests')
  @HttpCode(200)
  @Header('Cache-Control', CONNECT_CACHE_CONTROL)
  create(
    @Body(new ZodValidationPipe(connectCreateBodySchema)) body: ConnectCreateBody,
  ): Promise<ConnectCreateView> {
    return this.service.create(body);
  }

  @Post('connect-requests/:id/wait')
  @HttpCode(200)
  @Header('Cache-Control', CONNECT_CACHE_CONTROL)
  wait(
    @Param('id', new ZodValidationPipe(connectRequestIdSchema)) id: string,
    @Body(new ZodValidationPipe(connectWaitBodySchema)) body: ConnectWaitBody,
  ): Promise<ConnectRequestView> {
    return this.service.wait(body.userId, id, body.waitMs);
  }
}
