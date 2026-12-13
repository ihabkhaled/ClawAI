import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseFilters,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import {
  type AuthenticatedUser,
  type HighlightEstimateResponse,
  type HighlightJobDetail,
  type HighlightJobListResponse,
  type HighlightModelEligibilityResponse,
  type HighlightRetryDraftResponse,
} from '@claw/shared-types';
import { Throttle } from '@nestjs/throttler';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import {
  HIGHLIGHT_CREATE_THROTTLE,
  HIGHLIGHT_ELIGIBILITY_THROTTLE,
  HIGHLIGHT_ESTIMATE_THROTTLE,
  HIGHLIGHT_RETRY_DRAFT_THROTTLE,
} from '../constants/highlight-job.constants';
import {
  highlightAttestRightsBodySchema,
  highlightCreateJobBodySchema,
  highlightEstimateBodySchema,
  highlightIdParamSchema,
  highlightJobListQuerySchema,
  highlightModelEligibilityBodySchema,
  highlightResumeBodySchema,
} from '../dto/highlight-job.dto';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HighlightJobContinueService } from '../services/highlight-job-continue.service';
import { HighlightJobCreateService } from '../services/highlight-job-create.service';
import { HighlightJobLifecycleService } from '../services/highlight-job-lifecycle.service';
import { HighlightJobViewService } from '../services/highlight-job-view.service';
import { HighlightQuoteService } from '../services/highlight-quote.service';
import { HighlightRetryDraftService } from '../services/highlight-retry-draft.service';
import type {
  HighlightAttestRightsBody,
  HighlightCreateJobBody,
  HighlightEstimateBody,
  HighlightJobListQuery,
  HighlightModelEligibilityBody,
  HighlightResumeBody,
} from '../types/highlight-job-requests.types';

/**
 * Estimates and the caller's own jobs. A foreign id is always a 404. New work is gated inside its
 * service (HighlightAccessService); reading, cancelling and deleting stay open to the owner.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightJobsController {
  constructor(
    private readonly quotes: HighlightQuoteService,
    private readonly creation: HighlightJobCreateService,
    private readonly views: HighlightJobViewService,
    private readonly lifecycle: HighlightJobLifecycleService,
    private readonly retries: HighlightRetryDraftService,
    private readonly continuing: HighlightJobContinueService,
  ) {}

  @Post('estimates')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_ESTIMATE_THROTTLE)
  estimate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightEstimateBodySchema)) body: HighlightEstimateBody,
  ): Promise<HighlightEstimateResponse> {
    return this.quotes.estimate(user.id, body);
  }

  @Post('models/eligibility')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_ELIGIBILITY_THROTTLE)
  eligibility(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightModelEligibilityBodySchema))
    body: HighlightModelEligibilityBody,
  ): Promise<HighlightModelEligibilityResponse> {
    return this.quotes.eligibility(user.id, body.models);
  }

  @Post('jobs')
  @Throttle(HIGHLIGHT_CREATE_THROTTLE)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('accept-language') acceptLanguage: string | undefined,
    @Body(new ZodValidationPipe(highlightCreateJobBodySchema)) body: HighlightCreateJobBody,
  ): Promise<HighlightJobDetail> {
    return this.creation.create({ userId: user.id, idempotencyKey, acceptLanguage, body });
  }

  @Get('jobs')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(highlightJobListQuerySchema)) query: HighlightJobListQuery,
  ): Promise<HighlightJobListResponse> {
    return this.views.list(user.id, query);
  }

  @Get('jobs/:id')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<HighlightJobDetail> {
    return this.views.detail(user.id, jobId);
  }

  @Get('jobs/:id/retry-draft')
  @Throttle(HIGHLIGHT_RETRY_DRAFT_THROTTLE)
  retryDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<HighlightRetryDraftResponse> {
    return this.retries.draft(user.id, jobId);
  }

  @Post('jobs/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<HighlightJobDetail> {
    return this.lifecycle.cancel(user.id, jobId);
  }

  @Post('jobs/:id/resume')
  @HttpCode(HttpStatus.OK)
  resume(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
    @Body(new ZodValidationPipe(highlightResumeBodySchema)) body: HighlightResumeBody,
  ): Promise<HighlightJobDetail> {
    return this.lifecycle.resume(user.id, jobId, body);
  }

  /** The same failed job goes on from where it stopped (ADR-270 amendment); a 409 sends the UI to the wizard. */
  @Post('jobs/:id/continue')
  @HttpCode(HttpStatus.OK)
  continueJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<HighlightJobDetail> {
    return this.continuing.continueJob(user.id, jobId);
  }

  @Post('jobs/:id/rights')
  @HttpCode(HttpStatus.OK)
  attestRights(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
    @Headers('accept-language') acceptLanguage: string | undefined,
    @Body(new ZodValidationPipe(highlightAttestRightsBodySchema)) body: HighlightAttestRightsBody,
  ): Promise<HighlightJobDetail> {
    return this.lifecycle.attestRights({ userId: user.id, jobId, acceptLanguage, body });
  }

  @Delete('jobs/:id')
  @HttpCode(HttpStatus.ACCEPTED)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ZodValidationPipe(highlightIdParamSchema)) jobId: string,
  ): Promise<void> {
    return this.lifecycle.remove(user.id, jobId);
  }
}
