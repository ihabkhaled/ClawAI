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
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';

import { type ListDeepJobsDto, listDeepJobsSchema } from '../dto/deep-job-list.dto';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { ResearchAccessGuard } from '../../runtime-crawl/guards/research-access.guard';
import {
  type AttachDeepJobDto,
  attachDeepJobSchema,
  deepJobIdSchema,
  type StartDeepJobDto,
  startDeepJobSchema,
} from '../dto/deep-job.dto';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type {
  DeepJobDetail,
  DeepJobEligibility,
  DeepJobListResult,
  DeepJobView,
} from '../types/deep-research.types';

/**
 * Background research for the signed-in user. Jobs start only here, from a
 * person: there is deliberately no internal or service-token route.
 */
@Controller('research/deep')
@RequirePermissions(Permission.RESEARCH_USE)
export class DeepResearchController {
  private readonly listQuery = new ZodValidationPipe(listDeepJobsSchema);

  constructor(
    private readonly admission: DeepResearchAdmissionService,
    private readonly jobs: DeepResearchJobsService,
  ) {}

  @Get('eligibility')
  eligibility(@CurrentUser() user: AuthenticatedUser): Promise<DeepJobEligibility> {
    return this.admission.eligibility(user.id);
  }

  @Post('jobs')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ResearchAccessGuard)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(startDeepJobSchema)) dto: StartDeepJobDto,
  ): Promise<DeepJobView> {
    return this.admission.start(user.id, dto);
  }

  /**
   * The owner's jobs, a page at a time. A call with no query string at all gets the
   * older plain list, so a browser still running an earlier build keeps working.
   */
  @Get('jobs')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: Record<string, unknown>,
  ): Promise<DeepJobView[] | DeepJobListResult> {
    return Object.keys(query).length === 0
      ? this.jobs.list(user.id)
      : this.jobs.listPage(
          user.id,
          this.listQuery.transform(query, { type: 'query' }) as ListDeepJobsDto,
        );
  }

  @Get('jobs/:id')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<DeepJobDetail> {
    return this.jobs.get(user.id, id);
  }

  @Post('jobs/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<DeepJobDetail> {
    return this.jobs.cancel(user.id, id);
  }

  @Post('jobs/:id/chat')
  @HttpCode(HttpStatus.OK)
  attachToChat(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(attachDeepJobSchema)) dto: AttachDeepJobDto,
  ): Promise<DeepJobDetail> {
    return this.jobs.attachToChat(user.id, id, dto.threadId);
  }
}
