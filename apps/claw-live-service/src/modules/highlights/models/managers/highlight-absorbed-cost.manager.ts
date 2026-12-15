import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import type {
  HighlightModelFailure,
  HighlightPickedModelRequest,
} from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_ABSORBED_KEY_PREFIX,
  HIGHLIGHT_UNPAID_DIALS_PER_REQUEST,
  HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT,
  HIGHLIGHT_UNUSABLE_MODEL_STOP_AFTER,
} from '../constants/highlight-absorbed.constants';
import { HIGHLIGHT_ADMIN_PLAN_SLUG } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD } from '../constants/highlight-models.constants';
import { HighlightBudgetOutcome } from '../enums/highlight-budget-outcome.enum';
import { HighlightModelCallRepository } from '../repositories/highlight-model-call.repository';
import { HighlightPlatformBudgetService } from '../services/highlight-platform-budget.service';
import type { HighlightAbsorbedCost } from '../types/highlight-models.types';
import {
  highlightRefused,
  highlightTransient,
  withHighlightPickFault,
} from '../utilities/highlight-call-failure.utility';
import {
  HIGHLIGHT_PICK_FAULT_DIALLED_OUT,
  HIGHLIGHT_PICK_FAULT_UNUSABLE,
} from '../constants/highlight-fallback.constants';

/**
 * The platform's side of calls to a user's pick that the user does not pay for (ADR-250), and what
 * bounds them: a model that keeps failing a job is not called for it again, one user's unpaid calls
 * have a daily limit, and the platform's daily budgets apply. A billed dial is counted in the
 * platform ledger BEFORE it is sent, at the fixed unknown figure, and removed once the user paid:
 * a crash therefore leaves it counted, never lost.
 */
@Injectable()
export class HighlightAbsorbedCostManager {
  private readonly logger = new Logger(HighlightAbsorbedCostManager.name);

  constructor(
    private readonly calls: HighlightModelCallRepository,
    private readonly budget: HighlightPlatformBudgetService,
  ) {}

  /**
   * ADR-305: true when the user's unpaid calls of today reached the policy's daily limit. That is a limit of
   * ours, so it never fails a job: the caller sends the call through the platform's own path and records
   * HIGHLIGHT_UNPAID_LIMIT_REACHED. An admin plan never reaches it. Calls in flight are not counted, so a job
   * can pass the limit by what it runs at once.
   */
  async dailyLimitReached<TReply>(request: HighlightPickedModelRequest<TReply>): Promise<boolean> {
    if ((await this.calls.jobPlanSlug(request.jobId)) === HIGHLIGHT_ADMIN_PLAN_SLUG) return false;
    const [spent, limit] = await Promise.all([
      this.budget.absorbedTodayMicroUsd(request.userId),
      this.budget.unpaidDailyLimitMicroUsd(),
    ]);
    if (spent < limit) return false;
    this.logger.warn(
      `reason=${HighlightErrorCode.HIGHLIGHT_UNPAID_LIMIT_REACHED} the platform path takes the call jobId=${request.jobId} position=${String(request.position)}`,
    );
    return true;
  }

  /**
   * Why this pick may not be dialled now, or null: it keeps failing this job (ADR-250). The daily limit
   * is NOT a refusal any more (dailyLimitReached). Calls already in flight are not counted.
   */
  async refusalFor<TReply>(
    request: HighlightPickedModelRequest<TReply>,
  ): Promise<HighlightModelFailure | null> {
    const { jobId, provider, model } = request;
    const unusable = await this.budget.countUnusable(jobId, provider, model);
    if (unusable < HIGHLIGHT_UNUSABLE_MODEL_STOP_AFTER) return null;
    const usable = await this.calls.countForModel(jobId, provider, model);
    const isFailing =
      unusable >= HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT ||
      unusable - usable >= HIGHLIGHT_UNUSABLE_MODEL_STOP_AFTER;
    if (!isFailing) return null;
    this.logger.warn(
      `a pick keeps answering unusably and is not called again jobId=${jobId} position=${String(request.position)} unusable=${String(unusable)} usable=${String(usable)}`,
    );
    // The pick itself failed this job: the gateway may replace it (ADR-255).
    return withHighlightPickFault(
      highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID),
      HIGHLIGHT_PICK_FAULT_UNUSABLE,
    );
  }

  /** Counts one billed dial before it is sent. The key of its row, or why it may not be sent. */
  async openDial<TReply>(
    request: HighlightPickedModelRequest<TReply>,
    chatRequestId: string,
  ): Promise<string | HighlightModelFailure> {
    const keyPrefix = `${HIGHLIGHT_ABSORBED_KEY_PREFIX}${chatRequestId}#`;
    const idempotencyKey = `${keyPrefix}${randomUUID()}`;
    const reserved = await this.budget.reserve({
      bucket: this.budget.bucketOf(await this.calls.jobPlanSlug(request.jobId)),
      reservedMicroUsd: HIGHLIGHT_PLATFORM_UNKNOWN_COST_MICRO_USD,
      row: {
        idempotencyKey,
        jobId: request.jobId,
        stage: request.stage,
        provider: request.provider,
        model: request.model,
        units: request.images.length,
      },
      dialLimit: { keyPrefix, max: HIGHLIGHT_UNPAID_DIALS_PER_REQUEST },
    });
    if (reserved === HighlightBudgetOutcome.RESERVED) return idempotencyKey;
    if (reserved === HighlightBudgetOutcome.DIALLED_OUT) {
      this.logger.warn(`pick dialled out jobId=${request.jobId}`);
      return withHighlightPickFault(
        highlightRefused(HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE),
        HIGHLIGHT_PICK_FAULT_DIALLED_OUT,
      );
    }
    this.logger.error(`the platform daily budget is spent jobId=${request.jobId}`);
    return highlightTransient(HighlightErrorCode.HIGHLIGHT_CAPACITY);
  }

  /** The platform pays for this dial: the row says what, and for whom. */
  book(dialKey: string, cost: HighlightAbsorbedCost): Promise<void> {
    const { userId, systemFault, ...facts } = cost;
    // A cut-off reply is ours (ADR-305): no strike of the model, but the platform's cost stays attributed to the user,
    // so it counts toward the user's daily limit and stays visible to admins (security review 2026-12-15).
    return this.budget.settle(dialKey, {
      ...facts,
      succeeded: false,
      absorbedUserId: userId,
      ...(systemFault === true ? { unusableReply: false } : {}),
    });
  }

  /** Nothing was billed to the platform: never sent, refused, or the user paid. */
  discard(dialKey: string): Promise<void> {
    return this.budget.discard(dialKey);
  }
}
