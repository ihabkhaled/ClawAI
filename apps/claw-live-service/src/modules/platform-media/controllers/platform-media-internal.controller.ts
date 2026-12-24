import type { ServerResponse } from 'node:http';

import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { signalWhenCallerLeaves } from '../../media-links/utilities/media-link-abort.utility';
import { platformMediaDeliverSchema } from '../dto/platform-media.dto';
import { PlatformMediaService } from '../services/platform-media.service';
import type {
  PlatformMediaDeliverRequest,
  PlatformMediaDeliverResponse,
} from '../types/platform-media.types';

/** For chat-service only. Service token; `userId` names who is limited and who owns the file. */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/platform-media')
export class PlatformMediaInternalController {
  constructor(private readonly media: PlatformMediaService) {}

  @Post('deliver')
  @HttpCode(200)
  deliver(
    @Body(new ZodValidationPipe(platformMediaDeliverSchema)) body: PlatformMediaDeliverRequest,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<PlatformMediaDeliverResponse> {
    return this.media.deliver(body, signalWhenCallerLeaves(response));
  }
}
