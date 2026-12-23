import { Body, Controller, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import type { DeliverFileResponse } from '@claw/shared-types';
import { type Response } from 'express';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type DeliverFileDto, deliverFileSchema } from '../dto/deliver-file.dto';
import { LinkFileService } from '../services/link-file.service';
import { callerSignal } from '../utilities/caller-signal.utility';

/**
 * Service-to-service only (chat-service, ADR-315): the real bytes behind a user's link, or a file
 * the named user owns, scanned and handed back in the asked format.
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files')
export class FilesLinkInternalController {
  constructor(private readonly linkFileService: LinkFileService) {}

  @Public()
  @Post('deliver')
  @HttpCode(HttpStatus.OK)
  async deliver(
    @Body(new ZodValidationPipe(deliverFileSchema)) body: DeliverFileDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<DeliverFileResponse> {
    return this.linkFileService.deliver(body, callerSignal(response));
  }
}
