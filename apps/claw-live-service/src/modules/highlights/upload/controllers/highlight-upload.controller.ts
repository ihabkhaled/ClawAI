import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseFilters,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@claw/shared-auth';
import {
  type AuthenticatedUser,
  type HighlightCompleteUploadResponse,
  type HighlightCreateUploadRequest,
  type HighlightCreateUploadResponse,
  type HighlightUploadView,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import {
  HIGHLIGHT_UPLOAD_CHUNK_THROTTLE,
  HIGHLIGHT_UPLOAD_COMPLETE_THROTTLE,
  HIGHLIGHT_UPLOAD_CREATE_THROTTLE,
  HIGHLIGHT_UPLOAD_STATUS_THROTTLE,
} from '../constants/highlight-upload.constants';
import { highlightCreateUploadBodySchema } from '../dto/highlight-upload.dto';
import { HighlightUploadRouteService } from '../services/highlight-upload-route.service';

/**
 * A video file as the source of a job (ADR-254). `chunks/:index` takes a raw
 * `application/octet-stream` body: its parser is mounted for that path only (main bootstrap),
 * before Nest's JSON parser. Ids are not validated here: a malformed one is a 404 like an unknown one.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights/uploads')
export class HighlightUploadController {
  constructor(private readonly uploads: HighlightUploadRouteService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle(HIGHLIGHT_UPLOAD_CREATE_THROTTLE)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightCreateUploadBodySchema))
    body: HighlightCreateUploadRequest,
  ): Promise<HighlightCreateUploadResponse> {
    return this.uploads.create(user.id, body);
  }

  @Post(':id/chunks/:index')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_UPLOAD_CHUNK_THROTTLE)
  chunk(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('index') index: string,
    @Body() body: unknown,
  ): Promise<HighlightUploadView> {
    return this.uploads.chunk(user.id, id, /^\d{1,6}$/u.test(index) ? Number(index) : -1, body);
  }

  @Post(':id/complete')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(HIGHLIGHT_UPLOAD_COMPLETE_THROTTLE)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<HighlightCompleteUploadResponse> {
    return this.uploads.complete(user.id, id);
  }

  @Get(':id')
  @Throttle(HIGHLIGHT_UPLOAD_STATUS_THROTTLE)
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<HighlightUploadView> {
    return this.uploads.status(user.id, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle(HIGHLIGHT_UPLOAD_STATUS_THROTTLE)
  async cancel(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string): Promise<void> {
    await this.uploads.cancel(user.id, id);
  }
}
