import { CurrentUser } from '@claw/shared-auth';
import {
  type AuthenticatedUser,
  type HighlightMediaTokenRequest,
  type HighlightMediaTokenResponse,
} from '@claw/shared-types';
import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseFilters,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HIGHLIGHT_MEDIA_TOKEN_THROTTLE } from '../constants/highlight-delivery.constants';
import {
  highlightMediaClipIdSchema,
  highlightMediaTokenBodySchema,
} from '../dto/highlight-media.dto';
import { HighlightMediaErrorFilter } from '../filters/highlight-media-error.filter';
import { HighlightMediaTokenService } from '../services/highlight-media-token.service';

/** The owner's download links: no permission or plan gate, so people can always take their clips. */
@UseFilters(HighlightMediaErrorFilter)
@Controller('highlights/clips')
export class HighlightMediaTokenController {
  constructor(private readonly tokens: HighlightMediaTokenService) {}

  @Post(':id/media-tokens')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'private, no-store')
  @Throttle(HIGHLIGHT_MEDIA_TOKEN_THROTTLE)
  issue(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightMediaClipIdSchema)) clipId: string,
    @Body(new ZodValidationPipe(highlightMediaTokenBodySchema)) body: HighlightMediaTokenRequest,
  ): Promise<HighlightMediaTokenResponse> {
    return this.tokens.issue(user.id, clipId, body);
  }
}
