import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  DeepResearchBillingKind,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
  type DeepResearchQuoteAnswer,
  DeepResearchSettlement,
} from '@claw/shared-types';

import { BusinessException } from '../../../common/errors/business.exception';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { ResearchGovernanceSettingsService } from '../../governance/services/research-governance-settings.service';
import {
  hasAnyPrice,
  utcDayStart,
  utcMonthStart,
} from '../../governance/utilities/spend-cost.utility';
import { DeepAllowanceClient } from '../clients/deep-allowance.client';
import { DeepWriterPreflightClient } from '../clients/deep-writer-preflight.client';
import {
  DEEP_ADMISSION_REASON_REFUSALS,
  DEEP_ADMISSION_UNAVAILABLE_CODE,
  DEEP_ADMISSION_UNAVAILABLE_MESSAGE_KEY,
  DEEP_CONSENT_REQUIRED_CODE,
  DEEP_CONSENT_REQUIRED_MESSAGE_KEY,
  DEEP_NO_CREDIT_OR_LIMIT_MESSAGE_KEY,
  DEEP_PENDING_POLL_MS,
  DEEP_REQUEST_KEY_TAKEN_CODE,
  DEEP_REQUEST_KEY_TAKEN_MESSAGE_KEY,
} from '../constants/deep-admission.constants';
import {
  DEEP_JOB_REFUSAL_CODE_PREFIX,
  DEEP_JOB_REFUSAL_MESSAGE_KEY,
} from '../constants/deep-research.constants';
import { DeepJobAuditEvent } from '../enums/deep-job-audit-event.enum';
import { DeepJobRefusal } from '../enums/deep-job-refusal.enum';
import { DeepAllowanceRequestReleasedError } from '../errors/deep-allowance-request-released.error';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { readDeepJobRunLimits } from '../utilities/deep-job-run-limits.utility';
import { DeepDisclosureService } from './deep-disclosure.service';
import { DeepJobEventsService } from './deep-job-events.service';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import {
  accessRefusalOf,
  budgetFieldOf,
  effectiveCaps,
  isTransactionUnavailable,
  loadRefusalOf,
  optionCapsFieldOf,
  planRowOf,
  reserveFor,
  retentionFieldOf,
  secondLimitFieldOf,
  snapshotCapOf,
} from '../utilities/deep-job-admission.utility';
import { atLimitFieldOf } from '../utilities/deep-job-pause.utility';
import {
  hasNewerPricePolicy,
  implementsPricePolicy,
  newestPricePolicy,
} from '../utilities/deep-price-policy.utility';
import { readDeepPlannerLimits } from '../utilities/deep-planner-limits.utility';
import { reportReserveOf } from '../utilities/deep-report-funding.utility';
import { initialPlanState } from '../utilities/deep-job-query-planner.utility';
import { DeepResearchAvailability } from '../enums/deep-research-availability.enum';
import { availabilityOf } from '../utilities/deep-research-availability.utility';
import { refusalStatusOf } from '../utilities/deep-job-refusal.utility';
import { isPendingStage } from '../utilities/deep-job-queries.utility';
import { shownAllowanceOf, shownCapsOf, toJobView } from '../utilities/deep-job-view.utility';
import { DeepAdmissionLimitsService } from './deep-admission-limits.service';
import { DeepResearchFactsService } from './deep-research-facts.service';
import { DeepResearchSettingsService } from './deep-research-settings.service';
import type { ResearchJob } from '../../../generated/prisma';
import type {
  DeepAdmissionLimits,
  DeepJobAdmitted,
  DeepJobStartRequest,
  DeepSizeBounds,
} from '../types/deep-admission.types';
import type {
  DeepJobAdmissionContext,
  DeepJobAdmissionInput,
  DeepJobCaps,
  DeepJobEligibility,
  DeepJobOpenInput,
  DeepJobRequestedCaps,
  DeepJobRuleFields,
  DeepJobUsage,
  DeepJobUsageWindow,
  DeepJobView,
} from '../types/deep-research.types';

/**
 * Whether a user may start a Deep research job, and starting it (ADR-307).
 *
 * auth-service decides the plan, the monthly count, the price and the credit (`admit`). This service owns the
 * rest: the platform's load and money caps, the daily start limit, the job's size bounds and the order of
 * writes that keeps one request key to one job and one hold, even when two requests race or the process dies:
 *
 *   1. a start with a known key returns that job (replay), never a second one;
 *   2. under the platform lock the start is WRITTEN DOWN as a pending row (unique request key; never shown,
 *      never run); nothing is held yet, so a refusal here costs nothing;
 *   3. auth-service is asked once per attempt (never again while that row is pending);
 *   4. yes: the one request that still finds the row pending turns it into a queued job; no: the row is
 *      removed. No answer: the row stays and the sweep releases the hold after `admissionStaleSeconds`;
 *      the next start of that key is a fresh attempt.
 */
@Injectable()
export class DeepResearchAdmissionService {
  private readonly logger = new Logger(DeepResearchAdmissionService.name);

  constructor(
    private readonly settings: DeepResearchSettingsService,
    private readonly facts: DeepResearchFactsService,
    private readonly governance: ResearchGovernanceSettingsService,
    private readonly jobs: ResearchJobRepository,
    private readonly allowance: DeepAllowanceClient,
    private readonly limits: DeepAdmissionLimitsService,
    private readonly events: DeepJobEventsService,
    private readonly writerPreflight: DeepWriterPreflightClient,
    private readonly disclosure: DeepDisclosureService,
    @Optional() private readonly reader?: CachedSettingsReader,
  ) {}

  /** When a job started now must end at the latest (registry key `research.deepJob.jobTtlHours`). */
  private expiryOf(now: Date): Date {
    return new Date(now.getTime() + readDeepJobRunLimits(this.reader).jobTtlMs);
  }

  /**
   * The caps the page shows: the most a person may ask for (`caps`), and what a start with no choices runs
   * under (`startCaps`: the page left as is, and chat). Both are hidden when the user may not use the feature.
   */
  private shownCaps(
    context: DeepJobAdmissionContext,
    size: DeepSizeBounds,
    limits: DeepAdmissionLimits,
    allowanceCapMicroUsd: number | null,
  ): { caps: DeepJobCaps; startCaps: DeepJobCaps } {
    const plan = context.facts.isAdmin ? null : context.plan;
    return {
      caps: effectiveCaps(context.settings, size, plan, {}, allowanceCapMicroUsd),
      startCaps: effectiveCaps(
        context.settings,
        size,
        plan,
        {},
        allowanceCapMicroUsd,
        limits.defaults,
      ),
    };
  }

  /** A start that bought a budget is bounded by its money cap, not by the start defaults (ADR-311). */
  private startDefaults(
    request: DeepJobStartRequest,
    limits: DeepAdmissionLimits,
  ): DeepJobRequestedCaps {
    return request.budgetMicroUsd === null ? limits.defaults : {};
  }

  /** Only an administrator is told the state of the switch. */
  private availabilityShown(context: DeepJobAdmissionContext): DeepResearchAvailability | null {
    return context.facts.isAdmin ? availabilityOf(context.settings) : null;
  }

  /** What the start page shows. Reads only; an unreachable auth-service shows as "not available". */
  async eligibility(userId: string, now: Date = new Date()): Promise<DeepJobEligibility> {
    const limits = this.limits.current();
    const context = await this.contextOf(userId);
    const [snapshot, usage, queued, running] = await Promise.all([
      this.allowance.allowance(userId).catch(() => null),
      this.jobs.usage(this.windowOf(userId, now)),
      this.jobs.queuedOrder(),
      this.jobs.runningCount(),
    ]);
    const size = this.snapshotBounds(limits, snapshot);
    const { caps, startCaps } = this.shownCaps(context, size, limits, snapshotCapOf(snapshot));
    const reserve = reserveFor(startCaps, context.prices);
    const access = accessRefusalOf(context.settings, context.facts);
    const reason =
      access ?? this.blockedReason(snapshot, this.admissionOf(context, usage, reserve, limits));
    return {
      available: reason === null,
      reason,
      ...(access === null
        ? { caps: shownCapsOf(caps), startCaps: shownCapsOf(startCaps) }
        : { caps: null, startCaps: null }),
      monthlyJobs: snapshot?.limit ?? null,
      jobsUsedThisMonth: snapshot?.used ?? 0,
      pricesSet: hasAnyPrice(context.prices),
      allowance: snapshot === null ? null : shownAllowanceOf(snapshot),
      queueLength: queued.length,
      running,
      availability: this.availabilityShown(context),
      disclosureCheck: this.disclosure.enabled(),
    };
  }

  /**
   * The options on sale and the limits this person can accept now. Both null: nothing to pick from (the rule is not
   * on, an administrator, or auth-service did not answer). Reads only.
   */
  async quote(userId: string): Promise<DeepResearchQuoteAnswer> {
    const context = await this.contextOf(userId);
    const none: DeepResearchQuoteAnswer = { quote: null, reason: null };
    if (accessRefusalOf(context.settings, context.facts) !== null) {
      return none;
    }
    const { pricePolicyVersion } = newestPricePolicy();
    if (pricePolicyVersion === undefined) {
      return none;
    }
    try {
      return await this.allowance.quote({ userId, pricePolicyVersion });
    } catch (error) {
      this.logger.warn(`research.deep quote unread: ${describeErrorForLog(error)}`);
      return none;
    }
  }

  /**
   * Starts a job for a person (page) or for chat-service on their behalf. Safe to repeat with the same
   * request key: the same job comes back.
   */
  async start(request: DeepJobStartRequest, now: Date = new Date()): Promise<DeepJobView> {
    return this.begin(request, now, true);
  }

  /** `retryIfGone`: a first press that was refused removes its pending row; a waiting double press asks again once. */
  private async begin(
    request: DeepJobStartRequest,
    now: Date,
    retryIfGone: boolean,
  ): Promise<DeepJobView> {
    const limits = this.limits.current();
    const context = await this.contextOf(request.userId);
    const refused = accessRefusalOf(context.settings, context.facts);
    if (refused !== null) {
      throw this.refusal(refused);
    }
    const known = await this.jobs.findByRequestKey(request.requestKey);
    if (known !== null) {
      return this.resolveKnown(known, request, now, limits, retryIfGone);
    }
    this.disclosure.assertStartAllowed(request, request.disclosureConsent);
    await this.facts.assertTrialLive(request.userId);
    await this.assertReportAffordable(request);
    const input = this.openInput(request, context, limits, now);
    const opened = await this.jobs
      .openPending(this.windowOf(request.userId, now), request.requestKey, (usage) => {
        const busy = loadRefusalOf(this.admissionOf(context, usage, input.reserveMicroUsd, limits));
        return busy === null ? { refusal: null, input } : { refusal: busy };
      })
      .catch((error: unknown) => this.rejectBusyWrite(error));
    if (opened.job === null) {
      throw this.refusal(opened.refusal);
    }
    return opened.existing
      ? this.resolveKnown(opened.job, request, now, limits, retryIfGone)
      : this.admitAndActivate(opened.job, request, context, limits, now);
  }

  /**
   * A burst of starts can outwait the transaction limits while they queue for the platform lock. The transaction is
   * rolled back, so the caller may simply try again: a 503 with the usual words, never a 500.
   */
  private rejectBusyWrite(error: unknown): never {
    if (!isTransactionUnavailable(error)) {
      throw error;
    }
    this.logger.warn(`research.deep start not written: ${describeErrorForLog(error)}`);
    throw this.unavailable();
  }

  /**
   * A job never starts a report its owner cannot pay for (rule 46). A chat start already ran this check in chat-service;
   * a start from the page or the API runs it here, with the model it names. Nothing is written or held on a refusal.
   */
  private async assertReportAffordable(request: DeepJobStartRequest): Promise<void> {
    if (request.origin === DeepResearchJobOrigin.CHAT || request.model === null) {
      return;
    }
    await this.writerPreflight.assertCanWrite(request.userId, request.model);
  }

  /** A row with this key already exists: another request's finished job, its own pending row, or a stranger's. */
  private async resolveKnown(
    job: ResearchJob,
    request: DeepJobStartRequest,
    now: Date,
    limits: DeepAdmissionLimits,
    retryIfGone = false,
  ): Promise<DeepJobView> {
    if (job.userId !== request.userId) {
      throw new BusinessException(
        DEEP_REQUEST_KEY_TAKEN_MESSAGE_KEY,
        DEEP_REQUEST_KEY_TAKEN_CODE,
        HttpStatus.CONFLICT,
      );
    }
    if (!isPendingStage(job.stage)) {
      return toJobView(job, now);
    }
    // An attempt for this key is still pending: auth-service is never asked again for it. A double press waits for
    // the first press to finish and gets the same job; a row still pending after the wait is stale, the sweep
    // releases it, and the retry after that starts afresh with a new consent.
    const settled = await this.waitForPending(job, limits.pendingWaitMs);
    if (settled !== null) {
      return toJobView(settled, now);
    }
    // The first press was refused (its pending row is gone): the same key now gets the same answer from its own ask,
    // never a 503 for a request that was only a double press.
    if (retryIfGone && (await this.jobs.findById(job.id)) === null) {
      return this.begin(request, now, false);
    }
    throw this.unavailable();
  }

  /** Re-reads the row of a pending key until it is a real job, or `waitMs` has passed (null). */
  private async waitForPending(job: ResearchJob, waitMs: number): Promise<ResearchJob | null> {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.min(DEEP_PENDING_POLL_MS, deadline - Date.now()));
      });
      const current = await this.jobs.findById(job.id);
      if (current === null) {
        return null;
      }
      if (!isPendingStage(current.stage)) {
        return current;
      }
    }
    return null;
  }

  private async admitAndActivate(
    job: ResearchJob,
    request: DeepJobStartRequest,
    context: DeepJobAdmissionContext,
    limits: DeepAdmissionLimits,
    now: Date,
  ): Promise<DeepJobView> {
    await this.recordConsent(job, request);
    const admitted = await this.askAuth(job, request);
    const caps = effectiveCaps(
      context.settings,
      this.boundsOf(limits, admitted.size),
      context.facts.isAdmin ? null : context.plan,
      request.requested,
      admitted.maxCostMicroUsd,
      this.startDefaults(request, limits),
    );
    const won = await this.jobs
      .activate({
        jobId: job.id,
        billing: admitted.billing,
        size: admitted.size,
        priceMicroUsd: admitted.priceMicroUsd,
        caps,
        reserveMicroUsd: reserveFor(caps, context.prices),
        planSlug: context.facts.planSlug,
        openTier: context.facts.openTier === true,
        pricePolicyVersion: admitted.pricePolicyVersion,
        ...this.rulesFieldsOf(admitted, caps.maxCostMicroUsd),
        ...atLimitFieldOf(request, admitted),
        now,
        expiresAt: this.expiryOf(now),
      })
      // The hold stays with the pending row; the sweep releases it.
      .catch((error: unknown) => this.rejectBusyWrite(error));
    const current = await this.jobs.findById(job.id);
    if (current === null || isPendingStage(current.stage)) {
      // The sweep took the row first (the answer came after the stale limit). Its release may have passed
      // before this hold was made, so give the hold back here too: a release is idempotent, and a hold
      // without a job must never stay (auth-service also refuses an admit for an id it already released).
      await this.giveBack(job, request);
      throw this.unavailable();
    }
    if (won) {
      this.events.audit(current, DeepJobAuditEvent.START);
      this.logger.log(
        `research.deep started job=${current.id} size=${current.size} billing=${current.billing} ` +
          `maxQueries=${String(caps.maxQueries)} maxPages=${String(caps.maxPages)} maxMinutes=${String(caps.maxMinutes)}`,
      );
    }
    return toJobView(current, now);
  }

  /** Stored before anything else happens; without the record the start ends here, nothing held. */
  private async recordConsent(job: ResearchJob, request: DeepJobStartRequest): Promise<void> {
    try {
      await this.disclosure.record(job, request, request.disclosureConsent);
    } catch (error) {
      this.logger.warn(
        `research.deep consent not stored job=${job.id}: ${describeErrorForLog(error)}`,
      );
      await this.jobs.discardPending(job.id);
      throw this.unavailable();
    }
  }

  /** The job columns only some price rules write. */
  private rulesFieldsOf(
    admitted: Awaited<ReturnType<DeepResearchAdmissionService['askAuth']>>,
    maxCostMicroUsd: Parameters<typeof reportReserveOf>[1],
  ): Partial<DeepJobRuleFields> {
    return {
      ...(admitted.optionCaps === undefined ? {} : { optionCaps: admitted.optionCaps }),
      ...retentionFieldOf(admitted.reportRetentionDays),
      ...(hasNewerPricePolicy(admitted.pricePolicyVersion)
        ? {
            finalizationReserveMicroUsd: reportReserveOf(
              admitted.pricePolicyVersion,
              maxCostMicroUsd,
              admitted.optionCaps ?? [],
              readDeepPlannerLimits(this.reader).reportReservePercent,
            ),
          }
        : {}),
    };
  }

  /**
   * Asks auth-service and settles what the answer means for the pending row. Returns only on a yes. A
   * `confirmedPaid` is believed only for the exact price the person saw, checked before the ask (snapshot)
   * and after it (the answer): a price that moved in between releases the hold and asks again.
   */
  private async askAuth(job: ResearchJob, request: DeepJobStartRequest): Promise<DeepJobAdmitted> {
    let result: DeepResearchAdmissionResult;
    try {
      result = await this.allowance.admit({
        userId: request.userId,
        requestId: request.requestKey,
        confirmedPaid: await this.believedConfirmation(request),
        ...budgetFieldOf(request.budgetMicroUsd, request.options),
        ...secondLimitFieldOf(request),
        ...newestPricePolicy(),
      });
    } catch (error) {
      if (error instanceof DeepAllowanceRequestReleasedError) {
        // The id was released before: nothing held, nothing charged. End the start; a new start has a new key.
        await this.jobs.discardPending(job.id);
        throw this.unavailable();
      }
      // Unknown whether a hold was made: the pending row stays, and the sweep (or a retry) settles it.
      this.logger.warn(
        `research.deep admit unanswered job=${job.id}: ${describeErrorForLog(error)}`,
      );
      throw this.unavailable();
    }
    return this.admittedOf(job, request, result);
  }

  /** What the answer means for the pending row: the terms on a yes, the coded refusal or question on anything else. */
  private async admittedOf(
    job: ResearchJob,
    request: DeepJobStartRequest,
    result: DeepResearchAdmissionResult,
  ): Promise<DeepJobAdmitted> {
    if (result.outcome === DeepResearchAdmissionOutcome.REFUSED) {
      await this.jobs.discardPending(job.id);
      throw this.refusalOfReason(result);
    }
    if (result.outcome === DeepResearchAdmissionOutcome.NEEDS_CONSENT) {
      await this.jobs.discardPending(job.id);
      throw this.consentRequired(result);
    }
    if (
      result.outcome === DeepResearchAdmissionOutcome.PAID &&
      !(request.confirmedPaid && request.confirmedPriceMicroUsd === result.priceMicroUsd)
    ) {
      await this.giveBack(job, request);
      throw this.consentRequired(result);
    }
    const pricePolicyVersion = result.pricePolicyVersion ?? null;
    if (!implementsPricePolicy(pricePolicyVersion)) {
      // Never asked for: a job this image could neither run nor settle must not start.
      this.logger.error(
        `research.deep admit answered rule ${String(pricePolicyVersion)} job=${job.id}`,
      );
      await this.giveBack(job, request);
      throw this.unavailable();
    }
    return {
      pricePolicyVersion,
      billing: this.billingOf(result.outcome),
      size: result.size,
      priceMicroUsd:
        result.outcome === DeepResearchAdmissionOutcome.PAID ? result.priceMicroUsd : 0,
      maxCostMicroUsd: result.maxCostMicroUsd ?? null,
      ...optionCapsFieldOf(result.optionCaps, request.options),
      ...retentionFieldOf(result.reportRetentionDays),
    };
  }

  private async believedConfirmation(request: DeepJobStartRequest): Promise<boolean> {
    if (!request.confirmedPaid || request.confirmedPriceMicroUsd === null) {
      return false;
    }
    // A bought budget is the price the person chose: agreeing to exactly that amount is the whole consent.
    if (request.budgetMicroUsd !== null) {
      return request.confirmedPriceMicroUsd === request.budgetMicroUsd;
    }
    try {
      const snapshot = await this.allowance.allowance(request.userId);
      return snapshot.priceMicroUsd === request.confirmedPriceMicroUsd;
    } catch {
      throw new DeepAllowanceUnavailableError('price unreadable');
    }
  }

  /** A hold exists for a price the person did not agree to: give it back and discard the start. */
  private async giveBack(job: ResearchJob, request: DeepJobStartRequest): Promise<void> {
    try {
      await this.allowance.settle({
        userId: request.userId,
        requestId: request.requestKey,
        settlement: DeepResearchSettlement.RELEASE,
      });
      await this.jobs.discardPending(job.id);
    } catch (error) {
      // The row stays pending; the sweep releases and removes it.
      this.logger.warn(
        `research.deep release deferred job=${job.id}: ${describeErrorForLog(error)}`,
      );
    }
  }

  private billingOf(outcome: DeepResearchAdmissionOutcome): DeepResearchBillingKind {
    if (outcome === DeepResearchAdmissionOutcome.PAID) {
      return DeepResearchBillingKind.PAID;
    }
    return outcome === DeepResearchAdmissionOutcome.EXEMPT
      ? DeepResearchBillingKind.EXEMPT
      : DeepResearchBillingKind.INCLUDED;
  }

  private boundsOf(
    limits: DeepAdmissionLimits,
    size: DeepJobAdmitted['size'],
  ): DeepAdmissionLimits['standard'] {
    return size === DeepResearchJobSize.LARGE ? limits.large : limits.standard;
  }

  /** The upper bound is reserved first (a LARGE job); the real size is applied when auth-service has answered. */
  private openInput(
    request: DeepJobStartRequest,
    context: DeepJobAdmissionContext,
    limits: DeepAdmissionLimits,
    now: Date,
  ): DeepJobOpenInput {
    const caps = effectiveCaps(
      context.settings,
      limits.large,
      context.facts.isAdmin ? null : context.plan,
      request.requested,
      null,
      this.startDefaults(request, limits),
    );
    return {
      userId: request.userId,
      origin: request.origin,
      requestKey: request.requestKey,
      topic: request.topic,
      questions: request.questions,
      threadId: request.threadId,
      focus: request.focus,
      language: request.language,
      reportProvider: request.model?.provider ?? null,
      reportModel: request.model?.model ?? null,
      chatUserMessageId: request.chatUserMessageId,
      chatAssistantMessageId: request.chatAssistantMessageId,
      planSlug: context.facts.planSlug,
      openTier: context.facts.openTier === true,
      startedByAdmin: context.facts.isAdmin,
      caps,
      reserveMicroUsd: reserveFor(caps, context.prices),
      planState: initialPlanState(
        { topic: request.topic, questions: request.questions },
        request.scope,
      ),
      now,
      expiresAt: this.expiryOf(now),
    };
  }

  private async contextOf(userId: string): Promise<DeepJobAdmissionContext> {
    const [{ settings, plans }, facts, governance] = await Promise.all([
      this.settings.current(),
      this.facts.of(userId),
      this.governance.current(),
    ]);
    const research = governance.plans.find((plan) => plan.planSlug === facts.planSlug);
    return {
      settings,
      facts,
      plan: planRowOf(facts, plans),
      prices: governance.settings.unitCosts,
      userBudgetMicroUsd: research?.monthlyBudgetMicroUsd ?? null,
    };
  }

  private admissionOf(
    context: DeepJobAdmissionContext,
    usage: DeepJobUsage,
    reserveMicroUsd: number,
    limits: DeepAdmissionLimits,
  ): DeepJobAdmissionInput {
    const { settings, facts, userBudgetMicroUsd } = context;
    return {
      settings,
      facts,
      usage,
      reserveMicroUsd,
      userBudgetMicroUsd,
      startsPerUserPerDay: limits.startsPerUserPerDay,
      maxQueuedFreeJobs: limits.maxQueuedFreeJobs,
    };
  }

  private windowOf(userId: string, now: Date): DeepJobUsageWindow {
    return {
      userId,
      dayStart: utcDayStart(now),
      monthStart: utcMonthStart(now),
    };
  }

  private snapshotBounds(
    limits: DeepAdmissionLimits,
    snapshot: DeepResearchAllowanceSnapshot | null,
  ): DeepAdmissionLimits['standard'] {
    return snapshot === null ? limits.standard : this.boundsOf(limits, snapshot.size);
  }

  private blockedReason(
    snapshot: DeepResearchAllowanceSnapshot | null,
    admission: DeepJobAdmissionInput,
  ): DeepJobRefusal | null {
    const fromAuth =
      snapshot === null
        ? DeepJobRefusal.PLAN_UNREADABLE
        : this.snapshotRefusalOf(snapshot.blockedBy);
    return fromAuth ?? loadRefusalOf(admission);
  }

  private snapshotRefusalOf(reason: DeepResearchAdmissionReason | null): DeepJobRefusal | null {
    return reason === null
      ? null
      : (DEEP_ADMISSION_REASON_REFUSALS.get(reason) ?? DeepJobRefusal.PLAN_UNREADABLE);
  }

  private refusalOfReason(result: DeepResearchAdmissionResult): BusinessException {
    const refusal = this.snapshotRefusalOf(result.reason) ?? DeepJobRefusal.PLAN_UNREADABLE;
    return new BusinessException(
      refusal === DeepJobRefusal.NO_CREDIT_OR_LIMIT
        ? DEEP_NO_CREDIT_OR_LIMIT_MESSAGE_KEY
        : DEEP_JOB_REFUSAL_MESSAGE_KEY,
      `${DEEP_JOB_REFUSAL_CODE_PREFIX}${refusal}`,
      refusalStatusOf(refusal),
      {
        used: result.used,
        limit: result.limit,
        priceMicroUsd: result.priceMicroUsd,
        creditAvailableMicroUsd: result.creditAvailableMicroUsd,
        ...(result.budget === undefined ? {} : { budget: result.budget }),
        ...(result.eligibility === undefined ? {} : { eligibility: result.eligibility }),
      },
    );
  }

  /** 409: the monthly count is used and credit covers one more. The person must see the price and agree. */
  private consentRequired(result: DeepResearchAdmissionResult): BusinessException {
    return new BusinessException(
      DEEP_CONSENT_REQUIRED_MESSAGE_KEY,
      DEEP_CONSENT_REQUIRED_CODE,
      HttpStatus.CONFLICT,
      {
        priceMicroUsd: result.priceMicroUsd,
        used: result.used,
        limit: result.limit,
        creditAvailableMicroUsd: result.creditAvailableMicroUsd,
        ...(result.budget === undefined ? {} : { budget: result.budget }),
      },
    );
  }

  private unavailable(): BusinessException {
    return new BusinessException(
      DEEP_ADMISSION_UNAVAILABLE_MESSAGE_KEY,
      DEEP_ADMISSION_UNAVAILABLE_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private refusal(reason: DeepJobRefusal): BusinessException {
    return new BusinessException(
      DEEP_JOB_REFUSAL_MESSAGE_KEY,
      `${DEEP_JOB_REFUSAL_CODE_PREFIX}${reason}`,
      refusalStatusOf(reason),
    );
  }
}
