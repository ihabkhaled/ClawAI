import { Body, Controller, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  deepJobIdSchema,
  type InternalCancelDeepJobDto,
  internalCancelDeepJobSchema,
  type InternalStartDeepJobDto,
  internalStartDeepJobSchema,
} from '../dto/deep-job.dto';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { chatStartRequestOf } from '../utilities/deep-job-start-request.utility';
import type { DeepJobDetail, DeepJobView } from '../types/deep-research.types';

/**
 * chat-service starts a Deep research job for a person who picked the mode and pressed send (CONTRACTS section
 * 4). Like `internal/research/fetch`, the user JWT guard is lifted and `ServiceTokenGuard` is the real check;
 * nginx never routes `/internal`. The user id in the body is trusted only because the service token is. The
 * idempotency key is `chat:<userMessageId>`: a retry of the same message is the same job, never a second hold.
 * Admission asks auth-service exactly as the page does; there is no second, cheaper door.
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/research/deep')
export class DeepResearchInternalController {
  constructor(
    private readonly admission: DeepResearchAdmissionService,
    private readonly jobs: DeepResearchJobsService,
  ) {}

  @Post('jobs')
  @HttpCode(HttpStatus.ACCEPTED)
  start(
    @Body(new ZodValidationPipe(internalStartDeepJobSchema)) dto: InternalStartDeepJobDto,
  ): Promise<DeepJobView> {
    return this.admission.start(chatStartRequestOf(dto));
  }

  /**
   * Cancels a job for its owner with the same rules as the user's own cancel: another user's job is a 404, a
   * cancel before the first search gives the count and the price back, and a repeat changes nothing.
   */
  @Post('jobs/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(internalCancelDeepJobSchema)) dto: InternalCancelDeepJobDto,
  ): Promise<DeepJobDetail> {
    return this.jobs.cancel(dto.userId, id);
  }
}
