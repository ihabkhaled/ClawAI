import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Locale, Permission } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { deepJobIdSchema } from '../../deep-research/dto/deep-job.dto';
import {
  reportLocaleSchema,
  reportRevisionSchema,
  type SaveReportDto,
  saveReportSchema,
  type TranslateReportDto,
  translateReportSchema,
} from '../dto/deep-report.dto';
import { DeepReportTranslationService } from '../services/deep-report-translation.service';
import { DeepReportService } from '../services/deep-report.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type {
  ReportTranslationView,
  ReportVersionView,
  ReportView,
} from '../types/deep-report.types';

/** The owner's finished report: its versions, edits and translations. Another user's job is a 404. */
@Controller('research/deep/jobs/:id/report')
@RequirePermissions(Permission.RESEARCH_USE)
export class DeepReportController {
  constructor(
    private readonly reports: DeepReportService,
    private readonly translations: DeepReportTranslationService,
  ) {}

  @Get()
  view(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<ReportView> {
    return this.reports.view(user.id, id);
  }

  @Put()
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(saveReportSchema)) dto: SaveReportDto,
  ): Promise<ReportView> {
    return this.reports.save(user.id, id, dto);
  }

  @Get('revisions/:revision')
  revision(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Param('revision', new ZodValidationPipe(reportRevisionSchema)) revision: number,
  ): Promise<ReportVersionView> {
    return this.reports.revision(user.id, id, revision);
  }

  @Post('translations')
  @HttpCode(HttpStatus.ACCEPTED)
  translate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(translateReportSchema)) dto: TranslateReportDto,
  ): Promise<ReportTranslationView> {
    return this.translations.request(user.id, id, dto.locale);
  }

  @Get('translations/:locale')
  translation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Param('locale', new ZodValidationPipe(reportLocaleSchema)) locale: Locale,
  ): Promise<ReportTranslationView> {
    return this.translations.get(user.id, id, locale);
  }
}
