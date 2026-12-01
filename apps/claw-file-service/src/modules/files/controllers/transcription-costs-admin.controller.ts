import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import { Roles } from '../../../app/decorators/roles.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { UserRole } from '../../../common/enums';
import {
  type TranscriptionCostReportQueryDto,
  transcriptionCostReportQuerySchema,
} from '../dto/transcription-cost-report.dto';
import { TranscriptionCostReportService } from '../services/transcription-cost-report.service';
import { type TranscriptionCostReport } from '../types/transcription-cost-report.types';

/**
 * Admin role AND `ADMIN_USAGE_VIEW`, the gate of the other platform usage reports. Under the
 * already-proxied `/api/v1/files` prefix. Sums only: the table holds no user, file or text.
 */
@Controller('files/admin/transcription-costs')
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.ADMIN_USAGE_VIEW)
export class TranscriptionCostsAdminController {
  constructor(private readonly reports: TranscriptionCostReportService) {}

  @Get()
  async getReport(
    @Query(new ZodValidationPipe(transcriptionCostReportQuerySchema))
    query: TranscriptionCostReportQueryDto,
  ): Promise<TranscriptionCostReport> {
    return this.reports.report(query.days);
  }
}
