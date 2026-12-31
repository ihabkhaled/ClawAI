import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type PagePicturesDto, pagePicturesSchema } from '../dto/page-pictures.dto';
import { FetchService } from '../services/fetch.service';
import type { AllowedAddressesResponse, PagePicturesResponse } from '../types/page-picture.types';

/**
 * Service-to-service only (chat-service, ADR-359): which cited pages name a picture. Answers from pages this
 * service already read; it opens no page, spends no allowance and never fetches a picture.
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/research/page-pictures')
export class PagePicturesInternalController {
  constructor(private readonly service: FetchService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async find(
    @Body(new ZodValidationPipe(pagePicturesSchema)) dto: PagePicturesDto,
  ): Promise<PagePicturesResponse> {
    return { pictures: await this.service.findPagePictures(dto.urls) };
  }

  /** file-service follows a picture's redirects and knows no domain list, so chat asks here where it may have ended. */
  @Post('allowed')
  @HttpCode(HttpStatus.OK)
  allowed(
    @Body(new ZodValidationPipe(pagePicturesSchema)) dto: PagePicturesDto,
  ): AllowedAddressesResponse {
    return { allowed: this.service.allowedAddresses(dto.urls) };
  }
}
