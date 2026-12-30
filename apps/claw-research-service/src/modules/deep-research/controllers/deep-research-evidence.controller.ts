import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Public } from '@claw/shared-auth';
import type { DeepResearchEvidence } from '@claw/shared-types';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type DeepEvidenceQueryDto,
  deepEvidenceQuerySchema,
  deepJobIdSchema,
  type DeepReportWritebackAnswer,
  type DeepReportWritebackDto,
  deepReportWritebackSchema,
  type DeepWriterProgressDto,
  deepWriterProgressSchema,
} from '../dto/deep-job-report.dto';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { DeepJobEvidenceService } from '../services/deep-job-evidence.service';
import { DeepJobReportWritebackService } from '../services/deep-job-report-writeback.service';

/**
 * chat-service reads the numbered sources and notes of a job whose sources are ready, and sends the report it wrote
 * (CONTRACTS section 4). Like the other `internal` routes the user JWT guard is lifted and `ServiceTokenGuard` is the
 * real check; nginx never routes `/internal`. The user id is trusted only because the service token is, and it must
 * own the job: another user's job is a 404 on both routes.
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/research/deep')
export class DeepResearchEvidenceController {
  constructor(
    private readonly evidence: DeepJobEvidenceService,
    private readonly writeback: DeepJobReportWritebackService,
    private readonly handover: DeepJobHandoverManager,
  ) {}

  /** The report writer is still working: the job is not ended under it (see the hand-over sweep). */
  @Post('jobs/:id/writing')
  @HttpCode(HttpStatus.OK)
  async writing(
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(deepWriterProgressSchema)) body: DeepWriterProgressDto,
  ): Promise<{ waiting: boolean }> {
    return { waiting: await this.handover.writerProgress(id, body.userId) };
  }

  @Get('jobs/:id/evidence')
  evidenceOf(
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Query(new ZodValidationPipe(deepEvidenceQuerySchema)) query: DeepEvidenceQueryDto,
  ): Promise<DeepResearchEvidence> {
    return this.evidence.of(id, query.userId);
  }

  @Post('jobs/:id/report')
  @HttpCode(HttpStatus.OK)
  report(
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(deepReportWritebackSchema)) body: DeepReportWritebackDto,
  ): Promise<DeepReportWritebackAnswer> {
    return this.writeback.apply(id, body);
  }
}
