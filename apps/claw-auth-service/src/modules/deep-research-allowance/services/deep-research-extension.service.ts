import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  DeepResearchExtendRefusal,
  type DeepResearchExtendRequest,
  type DeepResearchExtendResult,
} from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import {
  DeepResearchAdmissionBilling,
  DeepResearchExtensionState,
} from '../../../generated/prisma';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { DEEP_RESEARCH_MS_PER_SECOND } from '../constants/deep-research-allowance.constants';
import { DeepResearchAdmissionRepository } from '../repositories/deep-research-admission.repository';
import { DeepResearchExtensionRepository } from '../repositories/deep-research-extension.repository';
import {
  type DeepResearchAdmissionRow,
  type DeepResearchTopUp,
} from '../types/deep-research-allowance.types';
import {
  type DeepResearchExtensionLimits,
  type DeepResearchExtensionRow,
} from '../types/deep-research-extension.types';
import { sleep } from '../utilities/deep-research-decision.utility';
import { storedRefusalOf } from '../utilities/deep-research-extension.utility';
import { readDeepResearchLimits } from '../utilities/deep-research-limits.utility';
import { maxCostOfTotal } from '../utilities/deep-research-wallet.utility';
import { DeepResearchCreditService } from './deep-research-credit.service';
import { DeepResearchPricePolicyService } from './deep-research-price-policy.service';
import { DeepResearchSubjectService } from './deep-research-subject.service';
import { DeepResearchWalletService } from './deep-research-wallet.service';

/**
 * Adds credit to a running wallet job that reached its limit. The steps: write the top-up as PENDING, take the
 * money, then APPLY it if the job is still running, else refuse it and give the money back.
 *
 * One approval key is one decision and at most one charge. Only the call that wrote the PENDING row ever charges;
 * a top-up whose owner died is decided from what the ledger shows and is never charged again. An answer is always a
 * decision; everything else is a 5xx, which the caller reads as unknown and asks again with the same key.
 */
@Injectable()
export class DeepResearchExtensionService {
  private readonly logger = new Logger(DeepResearchExtensionService.name);

  constructor(
    private readonly admissions: DeepResearchAdmissionRepository,
    private readonly extensions: DeepResearchExtensionRepository,
    private readonly credit: DeepResearchCreditService,
    private readonly policies: DeepResearchPricePolicyService,
    private readonly walletRule: DeepResearchWalletService,
    private readonly tunables: CachedSettingsReader,
    private readonly subjects: DeepResearchSubjectService,
  ) {}

  async extend(
    ask: DeepResearchExtendRequest,
    now: Date = new Date(),
  ): Promise<DeepResearchExtendResult> {
    const row = await this.admissions.find(ask.userId, ask.requestId);
    if (row === null || !this.hasLimitToRaise(row)) {
      return { applied: false, refusal: DeepResearchExtendRefusal.NOT_ACTIVE };
    }
    const limits = this.limits();
    const mayStart = await this.subjects.mayStart(ask.userId, now);
    const deadline = Date.now() + this.waitMs();
    do {
      const begun = await this.extensions.begin({
        admissionId: row.id,
        ask,
        mayStart,
        ...limits,
        now,
      });
      if (begun.kind === 'refused') return { applied: false, refusal: begun.refusal };
      if (begun.kind === 'decided') return this.answer(row, begun.extension);
      if (begun.kind === 'owned') {
        return this.answer(row, await this.chargeAndDecide(row, begun.extension, now));
      }
      await (this.isStale(begun.extension, now)
        ? this.takeOver(row, begun.extension, now)
        : this.waitForDecision(begun.extension.id, deadline));
    } while (Date.now() < deadline);
    throw this.unavailable();
  }

  /**
   * Called when a job is settled: a top-up that did not join it gives its charge back. One whose owner died is
   * refused here, so the job is not owed for ever. True while one is still being decided or its hold is still open.
   * Every attempt is looked at: a crash can leave a top-up behind when its request is started again.
   */
  async closeLeftovers(
    row: DeepResearchAdmissionRow,
    topUps: readonly DeepResearchTopUp[],
    now: Date,
  ): Promise<boolean> {
    let open = false;
    for (const topUp of topUps) {
      if (topUp.state === DeepResearchExtensionState.APPLIED) continue;
      const waiting = topUp.state === DeepResearchExtensionState.PENDING;
      if (waiting && !this.isStale(topUp, now)) {
        open = true;
        continue;
      }
      if (waiting) await this.extensions.decide(topUp, DeepResearchExtendRefusal.NOT_ACTIVE, now);
      open = (await this.giveBack(row, topUp)) || open;
    }
    return open;
  }

  /**
   * False for an included, flat-price or older budget job and for an administrator's. A wallet job of a rule this
   * image does not have gets no decision at all: the image that has the rule must give it.
   */
  private hasLimitToRaise(row: DeepResearchAdmissionRow): boolean {
    if (row.billing !== DeepResearchAdmissionBilling.WALLET) return false;
    if (!this.policies.hasRuleOf(row)) {
      this.logger.error(`top-up: price rule not in this image request=${row.requestId}`);
      throw this.unavailable();
    }
    if (maxCostOfTotal(row, 0n) !== null) return true;
    this.logger.error(`top-up ALERT: the terms of request=${row.requestId} cannot be read`);
    return false;
  }

  private limits(): DeepResearchExtensionLimits {
    const limits = readDeepResearchLimits(this.tunables);
    const { dailyChargeCapMicroUsd, maxBudgetMicroUsd } = limits;
    if (dailyChargeCapMicroUsd !== null && maxBudgetMicroUsd !== null) {
      return { ...limits, dailyChargeCapMicroUsd, maxBudgetMicroUsd };
    }
    this.logger.error('top-up: the daily limit or the largest budget cannot be read');
    throw this.unavailable();
  }

  private async chargeAndDecide(
    row: DeepResearchAdmissionRow,
    extension: DeepResearchExtensionRow,
    now: Date,
  ): Promise<DeepResearchExtensionRow> {
    const charged = await this.credit.charge({
      userId: row.userId,
      creditRequestId: extension.creditRequestId,
      priceMicroUsd: extension.addMicroUsd,
      since: row.createdAt,
    });
    return this.extensions.decide(
      extension,
      charged === null ? DeepResearchExtendRefusal.NO_CREDIT : null,
      now,
    );
  }

  /**
   * The owner died, or is only slow. What the ledger shows decides; charging here could charge twice beside a slow
   * owner, so an unpaid one is refused and the person approves again. A slow owner that charges later finds the
   * refusal and gives its charge back.
   */
  private async takeOver(
    row: DeepResearchAdmissionRow,
    extension: DeepResearchExtensionRow,
    now: Date,
  ): Promise<void> {
    const paid = await this.credit.isCharged({
      userId: row.userId,
      creditRequestId: extension.creditRequestId,
      since: row.createdAt,
    });
    this.logger.warn(
      `top-up: taking over a dead one request=${row.requestId} paid=${String(paid)}`,
    );
    await this.extensions.decide(extension, paid ? null : DeepResearchExtendRefusal.CONFLICT, now);
  }

  /** The stored decision. A refused one returns its charge first, also on a repeat: a crash may have stopped that. */
  private async answer(
    row: DeepResearchAdmissionRow,
    extension: DeepResearchExtensionRow,
  ): Promise<DeepResearchExtendResult> {
    if (extension.state !== DeepResearchExtensionState.APPLIED) {
      await this.giveBack(row, extension);
      return { applied: false, refusal: storedRefusalOf(extension) };
    }
    const total = extension.expectedTotalMicroUsd;
    const optionCaps = await this.walletRule.optionCaps(row);
    return {
      applied: true,
      totalBudgetMicroUsd: Number(total),
      maxCostMicroUsd: Number(maxCostOfTotal(row, total) ?? 0n),
      ...(optionCaps.length === 0 ? {} : { optionCaps }),
    };
  }

  /** Idempotent. True while the hold of the charge is still open: the settlement asks again. */
  private async giveBack(
    row: DeepResearchAdmissionRow,
    topUp: Pick<DeepResearchTopUp, 'creditRequestId'>,
  ): Promise<boolean> {
    const { pending } = await this.credit.refund({
      userId: row.userId,
      creditRequestId: topUp.creditRequestId,
      since: row.createdAt,
    });
    if (pending) this.logger.warn(`top-up: refund still pending request=${row.requestId}`);
    return pending;
  }

  private async waitForDecision(id: string, deadline: number): Promise<void> {
    const pollMs = this.tunables.get(authSettingsRegistry.settings.deepResearchClaimPollMs);
    while (Date.now() < deadline) {
      await sleep(pollMs);
      if (!(await this.extensions.isPending(id))) return;
    }
    throw this.unavailable();
  }

  private isStale(topUp: Pick<DeepResearchTopUp, 'createdAt'>, now: Date): boolean {
    const seconds = this.tunables.get(authSettingsRegistry.settings.deepResearchClaimStaleSeconds);
    return now.getTime() - topUp.createdAt.getTime() > seconds * DEEP_RESEARCH_MS_PER_SECOND;
  }

  private waitMs(): number {
    return (
      this.tunables.get(authSettingsRegistry.settings.deepResearchClaimWaitSeconds) *
      DEEP_RESEARCH_MS_PER_SECOND
    );
  }

  /** A 5xx on purpose: the caller reads it as "not known yet" and asks again with the same key. */
  private unavailable(): BusinessException {
    return new BusinessException(
      'This Deep research top-up cannot be answered yet; ask again with the same key',
      'DEEP_RESEARCH_EXTENSION_UNDECIDED',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
