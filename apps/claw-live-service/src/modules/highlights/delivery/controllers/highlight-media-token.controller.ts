import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightMediaTokenRequest,
  type HighlightMediaTokenResponse,
  Permission,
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
  UseGuards,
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

@UseGuards(PermissionGuard)
@RequirePermissions(Permission.HIGHLIGHTS_USE)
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
