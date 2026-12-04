import type { ServerResponse } from 'node:http';

import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';
import type {
  MediaLinkDescribeRequest,
  MediaLinkDescribeResponse,
  MediaLinkFetchRequest,
  MediaLinkFetchResponse,
} from '@claw/shared-types';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { mediaLinkDescribeSchema, mediaLinkFetchSchema } from '../dto/media-link.dto';
import { MediaLinkDescribeService } from '../services/media-link-describe.service';
import { MediaLinkFetchService } from '../services/media-link-fetch.service';
import { signalWhenCallerLeaves } from '../utilities/media-link-abort.utility';

/**
 * Chat link analysis for chat-service (ADR-271). Service token only; nginx answers 404 for
 * `/api/v1/internal/`. `userId` is the caller's: it names who is rate limited and who owns the file.
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/media-links')
export class MediaLinksInternalController {
  constructor(
    private readonly descriptions: MediaLinkDescribeService,
    private readonly videos: MediaLinkFetchService,
  ) {}

  @Post('describe')
  @HttpCode(200)
  describe(
    @Body(new ZodValidationPipe(mediaLinkDescribeSchema)) body: MediaLinkDescribeRequest,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<MediaLinkDescribeResponse> {
    return this.descriptions.describe(body, signalWhenCallerLeaves(response));
  }

  @Post('fetch')
  @HttpCode(200)
  fetch(
    @Body(new ZodValidationPipe(mediaLinkFetchSchema)) body: MediaLinkFetchRequest,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<MediaLinkFetchResponse> {
    return this.videos.fetch(body, signalWhenCallerLeaves(response));
  }
}
