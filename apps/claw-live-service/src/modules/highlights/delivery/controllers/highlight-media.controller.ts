import { Public } from '@claw/shared-auth';
import { Controller, Get, Headers, Param, Res, UseFilters } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HIGHLIGHT_MEDIA_FILE_THROTTLE } from '../constants/highlight-delivery.constants';
import { highlightMediaTokenParamSchema } from '../dto/highlight-media.dto';
import { HighlightMediaErrorFilter } from '../filters/highlight-media-error.filter';
import { HighlightMediaResponseManager } from '../managers/highlight-media-response.manager';
import { HighlightMediaFileService } from '../services/highlight-media-file.service';

/**
 * Public because a `<video>` element and a download link send no bearer header: the signed token in
 * the path is the credential. It must never be logged (see highlight-media-log.utility.ts).
 */
@UseFilters(HighlightMediaErrorFilter)
@Controller('highlights/media')
export class HighlightMediaController {
  constructor(
    private readonly files: HighlightMediaFileService,
    private readonly responses: HighlightMediaResponseManager,
  ) {}

  @Public()
  @Get(':token')
  @Throttle(HIGHLIGHT_MEDIA_FILE_THROTTLE)
  async download(
    @Param('token', new ZodValidationPipe(highlightMediaTokenParamSchema)) token: string,
    @Headers('range') range: string | undefined,
    @Headers('if-range') ifRange: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    await this.responses.send(response, await this.files.open(token, { range, ifRange }));
  }
}
