import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type DeepResearchQuoteAnswer, Permission } from '@claw/shared-types';

import { type ListDeepJobsDto, listDeepJobsSchema } from '../dto/deep-job-list.dto';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type AttachDeepJobDto,
  attachDeepJobSchema,
  deepJobIdSchema,
  type DisclosureCheckDto,
  disclosureCheckSchema,
  type FinishDeepJobDto,
  finishDeepJobSchema,
  type ResumeDeepJobDto,
  resumeDeepJobSchema,
  type StartDeepJobDto,
  startDeepJobSchema,
  type TopUpDeepJobDto,
  topUpDeepJobSchema,
} from '../dto/deep-job.dto';
import { pageStartRequestOf } from '../utilities/deep-job-start-request.utility';
import { DeepDisclosureService } from '../services/deep-disclosure.service';
import { DeepJobDecisionsService } from '../services/deep-job-decisions.service';
import { DeepResearchAdmissionService } from '../services/deep-research-admission.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import type { DeepDisclosureCheck } from '../types/deep-disclosure.types';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type {
  DeepJobDetail,
  DeepJobEligibility,
  DeepJobListResult,
  DeepJobView,
} from '../types/deep-research.types';

/**
 * Deep research jobs for the signed-in user. A job starts here (the page) or from chat-service on a person's
 * click (`internal/research/deep/jobs`); no model and no tool call can start one. auth-service decides the
 * plan, the monthly count and the price, so this route needs no plan feature of its own (ADR-307).
 */
@Controller('research/deep')
@RequirePermissions(Permission.RESEARCH_USE)
export class DeepResearchController {
  private readonly listQuery = new ZodValidationPipe(listDeepJobsSchema);

  constructor(
    private readonly admission: DeepResearchAdmissionService,
    private readonly jobs: DeepResearchJobsService,
    private readonly decisions: DeepJobDecisionsService,
    private readonly disclosure: DeepDisclosureService,
  ) {}

  @Get('eligibility')
  async eligibility(@CurrentUser() user: AuthenticatedUser): Promise<DeepJobEligibility> {
    const [eligibility, hasHistory] = await Promise.all([
      this.admission.eligibility(user.id),
      this.jobs.hasHistory(user.id),
    ]);
    return { ...eligibility, hasHistory };
  }

  @Get('quote')
  quote(@CurrentUser() user: AuthenticatedUser): Promise<DeepResearchQuoteAnswer> {
    return this.admission.quote(user.id);
  }

  /** What the privacy warning would show. A local pattern check: nothing is stored and nothing leaves. */
  @Post('disclosure-check')
  @HttpCode(HttpStatus.OK)
  disclosureCheck(
    @Body(new ZodValidationPipe(disclosureCheckSchema)) dto: DisclosureCheckDto,
  ): DeepDisclosureCheck {
    return this.disclosure.check({
      topic: dto.topic,
      questions: dto.questions ?? [],
      focus: dto.focus ?? null,
    });
  }

  @Post('jobs')
  @HttpCode(HttpStatus.ACCEPTED)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(startDeepJobSchema)) dto: StartDeepJobDto,
  ): Promise<DeepJobView> {
    return this.admission.start(pageStartRequestOf(user.id, dto));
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

  /** Adds money to a job that used the limit its owner accepted. */
  /** The owner takes back the privacy consent of one job: nothing more of it is sent out. */
  @Post('jobs/:id/consent/withdraw')
  @HttpCode(HttpStatus.OK)
  withdrawConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<DeepJobDetail> {
    return this.jobs.withdrawConsent(user.id, id);
  }

  @Post('jobs/:id/top-up')
  @HttpCode(HttpStatus.OK)
  topUp(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(topUpDeepJobSchema)) dto: TopUpDeepJobDto,
  ): Promise<DeepJobDetail> {
    return this.decisions.topUp(user.id, id, dto);
  }

  /** Stops the searching and writes the report from what was found so far. */
  @Post('jobs/:id/finish')
  @HttpCode(HttpStatus.OK)
  finish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(finishDeepJobSchema)) dto: FinishDeepJobDto,
  ): Promise<DeepJobDetail> {
    return this.decisions.finish(user.id, id, dto);
  }

  /** Stops the searching until the owner resumes. Refused while the registry switch is off. */
  @Post('jobs/:id/pause')
  @HttpCode(HttpStatus.OK)
  pause(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<DeepJobDetail> {
    return this.decisions.pause(user.id, id);
  }

  @Post('jobs/:id/resume')
  @HttpCode(HttpStatus.OK)
  resume(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
    @Body(new ZodValidationPipe(resumeDeepJobSchema)) dto: ResumeDeepJobDto,
  ): Promise<DeepJobDetail> {
    return this.decisions.resume(user.id, id, dto);
  }

  @Delete('jobs/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(deepJobIdSchema)) id: string,
  ): Promise<void> {
    return this.jobs.remove(user.id, id);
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
