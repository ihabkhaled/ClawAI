import { Body, Controller, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { type Response } from 'express';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  DEEP_SHARE_CACHE_CONTROL,
  DEEP_SHARE_ROBOTS,
} from '../../deep-research/constants/deep-share.constants';
import { DeepShareThrottleGuard } from '../../deep-research/guards/deep-share-throttle.guard';
import { type SharedTranslationDto, sharedTranslationSchema } from '../dto/deep-report.dto';
import { SharedReportTranslationService } from '../services/shared-report-translation.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { ReportTranslationView } from '../types/deep-report.types';

/**
 * A shared report in another language. NOT public: only a signed-in person may ask (owner decision 2026-12-31).
 * A POST for the same reason as the public read: the token is a secret and a URL is logged.
 */
@Controller('research/deep/shared/translations')
@UseGuards(DeepShareThrottleGuard)
export class SharedReportTranslationController {
  constructor(private readonly translations: SharedReportTranslationService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  request(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(sharedTranslationSchema)) dto: SharedTranslationDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReportTranslationView> {
    this.seal(response);
    return this.translations.request(user.id, dto.token, dto.locale);
  }

  @Post('status')
  @HttpCode(HttpStatus.OK)
  status(
    @Body(new ZodValidationPipe(sharedTranslationSchema)) dto: SharedTranslationDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ReportTranslationView> {
    this.seal(response);
    return this.translations.status(dto.token, dto.locale);
  }

  private seal(response: Response): void {
    response.setHeader('Cache-Control', DEEP_SHARE_CACHE_CONTROL);
    response.setHeader('X-Robots-Tag', DEEP_SHARE_ROBOTS);
    response.setHeader('Referrer-Policy', 'no-referrer');
  }
}
