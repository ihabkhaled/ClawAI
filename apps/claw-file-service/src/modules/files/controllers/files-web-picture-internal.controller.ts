import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import type { WebPictureRead } from '@claw/shared-types';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type ReadWebPictureDto,
  readWebPictureSchema,
  type StoreWebPictureDto,
  storeWebPictureSchema,
} from '../dto/web-picture.dto';
import { WebPictureService } from '../services/web-picture.service';

/** Service-to-service only (chat-service, ADR-359): the picture of a cited web page, read and then kept. */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files')
export class FilesWebPictureInternalController {
  constructor(private readonly webPictures: WebPictureService) {}

  /** Fetches, scans and re-encodes; stores nothing. */
  @Public()
  @Post('read-web-picture')
  @HttpCode(HttpStatus.OK)
  async read(
    @Body(new ZodValidationPipe(readWebPictureSchema)) body: ReadWebPictureDto,
  ): Promise<WebPictureRead> {
    return this.webPictures.read(body.url);
  }

  /** Scans again and keeps the copy for its user until it expires. */
  @Public()
  @Post('store-web-picture')
  @HttpCode(HttpStatus.CREATED)
  async store(
    @Body(new ZodValidationPipe(storeWebPictureSchema)) body: StoreWebPictureDto,
  ): Promise<{ fileId: string }> {
    return this.webPictures.store(body);
  }
}
