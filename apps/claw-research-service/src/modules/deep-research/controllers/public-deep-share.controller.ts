import { Body, Controller, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';
import { type Response } from 'express';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { DEEP_SHARE_CACHE_CONTROL, DEEP_SHARE_ROBOTS } from '../constants/deep-share.constants';
import { type ReadDeepShareDto, readDeepShareSchema } from '../dto/deep-share.dto';
import { DeepShareThrottleGuard } from '../guards/deep-share-throttle.guard';
import { DeepShareService } from '../services/deep-share.service';
import type { DeepSharePublicView } from '../types/deep-share.types';

/**
 * The one anonymous read of a shared job. A POST although it changes nothing: the token is a secret and a
 * URL is logged. The headers are set before the lookup, so a refusal carries them too.
 */
@Controller('research/deep/shared')
@Public()
export class PublicDeepShareController {
  constructor(private readonly shares: DeepShareService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(DeepShareThrottleGuard)
  read(
    @Body(new ZodValidationPipe(readDeepShareSchema)) dto: ReadDeepShareDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DeepSharePublicView> {
    response.setHeader('Cache-Control', DEEP_SHARE_CACHE_CONTROL);
    response.setHeader('X-Robots-Tag', DEEP_SHARE_ROBOTS);
    response.setHeader('Referrer-Policy', 'no-referrer');
    return this.shares.read(dto.token);
  }
}
