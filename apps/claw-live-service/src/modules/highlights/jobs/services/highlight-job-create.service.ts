import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { HighlightErrorCode, type HighlightJobDetail } from '@claw/shared-types';

import { HIGHLIGHT_START_GATE_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightStartGatePort } from '../../contracts/ports/highlight-start-gate.port';
import { highlightTokenRoomError } from '../../contracts/utilities/highlight-token-room.utility';
import { HIGHLIGHT_IDEMPOTENCY_KEY_PATTERN } from '../constants/highlight-job.constants';
import { HighlightAdmissionKind } from '../enums/highlight-admission-kind.enum';
import { HighlightJobRepository } from '../repositories/highlight-job.repository';
import type { HighlightAdmissionResult } from '../types/highlight-job-records.types';
import type {
  HighlightCallerPlan,
  HighlightCreateCommand,
  HighlightQuote,
} from '../types/highlight-job-requests.types';
import {
  highlightPlanAllowsCreate,
  highlightPlanLimitError,
  highlightUsageWindow,
} from '../utilities/highlight-admission.utility';
import { highlightApprovalError } from '../utilities/highlight-approval.utility';
import { toHighlightNewJob, toHighlightNewModels } from '../utilities/highlight-new-job.utility';
import { highlightAdmissionError } from '../utilities/highlight-picks.utility';
import { highlightRightsVersionError } from '../utilities/highlight-publish.utility';
import { highlightRequestHash } from '../utilities/highlight-request-hash.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightJobViewService } from './highlight-job-view.service';
import { HighlightPublishCheckService } from './highlight-publish-check.service';
import { HighlightQuoteService } from './highlight-quote.service';
import { HighlightRightsService } from './highlight-rights.service';

/**
 * `POST /highlights/jobs`. A repeated Idempotency-Key returns the first job (another body is a
 * 409) before anything else is checked, so a retry never fails on an expired probe token. A new
 * job needs feature access, a plan row that does not refuse it (the retired `enabled` flag can
 * only refuse, and never an administrator), the estimate's policy version, admitted picks, an
 * approved maximum that covers the estimate and room under the plan's limits.
 */
@Injectable()
export class HighlightJobCreateService {
  private readonly logger = new Logger(HighlightJobCreateService.name);

  constructor(
    private readonly access: HighlightAccessService,
    private readonly quotes: HighlightQuoteService,
    private readonly publishing: HighlightPublishCheckService,
    private readonly rights: HighlightRightsService,
    private readonly jobs: HighlightJobRepository,
    private readonly views: HighlightJobViewService,
    // Optional only so the control modules boot alone; without it no job is created.
    @Optional()
    @Inject(HIGHLIGHT_START_GATE_PORT)
    private readonly startGate?: HighlightStartGatePort,
  ) {}

  async create(command: HighlightCreateCommand): Promise<HighlightJobDetail> {
    const idempotencyKey = this.idempotencyKey(command.idempotencyKey);
    const requestHash = highlightRequestHash(command.body);
    const first = await this.jobs.findByIdempotencyKey(command.userId, idempotencyKey);
    if (first !== null)
      return this.replay(command.userId, first.id, first.requestHash, requestHash);
    const caller = await this.admittedCaller(command);
    const quote = await this.quotes.quote(command.userId, command.body, caller);
    this.refuse(
      highlightAdmissionError(quote.admissions, caller.policy.config) ??
        highlightApprovalError(
          command.body.approvedMaxMicroUsd,
          quote.estimate,
          caller.policy.config,
        ),
    );
    // Last, before the job exists and so before its first vendor call (never asked again).
    if (this.startGate === undefined) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
    }
    await this.startGate.assertMayStart(command.userId);
    const result = await this.admit(command, caller, quote, { idempotencyKey, requestHash });
    if (result.kind === HighlightAdmissionKind.REFUSED) {
      throw new HighlightError(result.errorCode);
    }
    if (result.kind === HighlightAdmissionKind.EXISTING) {
      return this.replay(command.userId, result.jobId, result.requestHash, requestHash);
    }
    this.logger.log(`job ${result.jobId} created under policy ${String(caller.policy.version)}`);
    return this.views.detail(command.userId, result.jobId);
  }

  private async admittedCaller(command: HighlightCreateCommand): Promise<HighlightCallerPlan> {
    const caller = await this.access.requireNewWork(command.userId);
    if (command.body.policyVersion !== caller.policy.version) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_POLICY_CHANGED);
    }
    if (!highlightPlanAllowsCreate(caller)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED);
    }
    this.refuse(highlightRightsVersionError(command.body.rights));
    // A job cannot start on an empty daily token window (ADR-257). The money limit is `may-start`'s.
    this.refuse(highlightTokenRoomError(caller));
    return caller;
  }

  private async admit(
    command: HighlightCreateCommand,
    caller: HighlightCallerPlan,
    quote: HighlightQuote,
    keys: { idempotencyKey: string; requestHash: string },
  ): Promise<HighlightAdmissionResult> {
    const accepted = command.body.rights?.accepted === true;
    const youtubeAccountId = await this.publishing.check({
      userId: command.userId,
      publish: command.body.publish,
      rightsAccepted: accepted,
      uploadsEnabled: caller.policy.config.uploadsEnabled,
      platform: quote.claims.platform,
    });
    return this.jobs.admit({
      userId: command.userId,
      idempotencyKey: keys.idempotencyKey,
      window: highlightUsageWindow(new Date()),
      data: toHighlightNewJob({
        quote,
        caller,
        requestHash: keys.requestHash,
        publish: command.body.publish,
        youtubeAccountId,
        approvedMaxMicroUsd: command.body.approvedMaxMicroUsd,
      }),
      models: toHighlightNewModels(quote.admissions),
      attestation: accepted
        ? this.rights.attestation(quote.claims.sourceIdentity, command.acceptLanguage)
        : null,
      refuse: (usage) => highlightPlanLimitError(caller.plan, usage),
    });
  }

  private replay(
    userId: string,
    jobId: string,
    storedHash: string,
    requestHash: string,
  ): Promise<HighlightJobDetail> {
    if (storedHash !== requestHash) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_CONFLICT);
    }
    return this.views.detail(userId, jobId);
  }

  private idempotencyKey(header: string | undefined): string {
    if (header === undefined || !HIGHLIGHT_IDEMPOTENCY_KEY_PATTERN.test(header)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_IDEMPOTENCY_KEY_REQUIRED);
    }
    return header;
  }

  private refuse(errorCode: HighlightErrorCode | null): void {
    if (errorCode !== null) throw new HighlightError(errorCode);
  }
}
