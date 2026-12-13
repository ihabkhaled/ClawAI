import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightChargeKind } from '../../../../generated/prisma';
import { HIGHLIGHT_PLATFORM_ABSORBED_ON_REFUSAL } from '../../contracts/constants/highlight-platform-charge.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type { HighlightPlatformChargePort } from '../../contracts/ports/highlight-platform-charge.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type {
  HighlightChargeOutcome,
  HighlightFixedCharge,
} from '../../contracts/types/highlight-charge.types';
import type {
  HighlightPlatformCall,
  HighlightPlatformWork,
} from '../../contracts/types/highlight-platform-charge.types';
import { highlightSweepShare } from '../../contracts/utilities/highlight-platform-calls.utility';
import {
  highlightPlatformChargeKey,
  highlightPlatformChargeKeyPrefix,
} from '../../contracts/utilities/highlight-platform-charge.utility';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { HighlightFixedOpenKind } from '../enums/highlight-fixed-open-kind.enum';
import { HighlightMeterUnavailableError } from '../errors/highlight-meter-unavailable.error';
import { HIGHLIGHT_WHOLE_CALL_SHARE } from '../constants/highlight-platform-estimate.constants';
import { HighlightFixedChargeManager } from '../managers/highlight-fixed-charge.manager';
import { HighlightSpendRepository } from '../repositories/highlight-spend.repository';
import type { HighlightFixedOpen } from '../types/highlight-billing.types';
import type { HighlightPlatformChargeLine } from '../types/highlight-platform-estimate.types';
import { highlightDueMicroUsd } from '../utilities/highlight-fixed-charge.utility';
import { highlightWithRetries } from '../utilities/highlight-estimate.utility';
import {
  highlightPlatformChargeLine,
  highlightPlatformDueMicroUsd,
} from '../utilities/highlight-platform-charge-line.utility';
import { highlightPlatformQuote } from '../utilities/highlight-platform-estimate.utility';
import { highlightPlatformRatesOf } from '../utilities/highlight-platform-rates.utility';
import { HighlightCallPricingService } from './highlight-call-pricing.service';

/**
 * HighlightPlatformChargePort (HIGHLIGHT_PLATFORM_CHARGE_PORT, ADR-303): the platform steps of the
 * quality wave are charged to the user's wallet at their real reported cost, through the fixed-charge
 * path the plan fees use (one reservation against the approved maximum, one hold, one ledger row, one
 * finalize), under one key per request id. What a job can be charged is held to what it was quoted:
 * one call's charge never passes its quoted maximum, and a step's charges together never pass its
 * estimate line, both read from the SAME `highlightPlatformQuote` the estimate multiplies out.
 *
 * Nothing is charged when the call did not give a usable answer, when its cost is unknown, or when
 * it threw: the hold is given back and the key stays free, so a later usable answer is charged once.
 * A Free job's calls stay the platform's (the estimate quotes it nothing).
 */
@Injectable()
export class HighlightPlatformChargeService implements HighlightPlatformChargePort {
  private readonly logger = new Logger(HighlightPlatformChargeService.name);

  constructor(
    private readonly repository: HighlightSpendRepository,
    private readonly fixed: HighlightFixedChargeManager,
    private readonly pricing: HighlightCallPricingService,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async run<TValue>(
    call: HighlightPlatformCall,
    work: () => Promise<HighlightPlatformWork<TValue>>,
  ): Promise<HighlightChargeOutcome<TValue>> {
    const quoted = await this.lineOf(call);
    if (quoted === null || quoted.line.reserveMicroUsd === 0n) return this.uncharged(work);
    const { line, policyVersion } = quoted;
    const placed = await this.fixed.openWithin(
      {
        idempotencyKey: highlightPlatformChargeKey(call.category, call.requestId),
        jobId: call.jobId,
        userId: call.userId,
        kind: HighlightChargeKind.MODEL,
        units: 1,
        amountMicroUsd: line.reserveMicroUsd,
        policyVersion,
        signal: call.signal,
      },
      {
        keyPrefix: highlightPlatformChargeKeyPrefix(call.category),
        capMicroUsd: line.capMicroUsd,
      },
    );
    if (placed === null) {
      // The job's calls of this step already add up to what it was quoted: the rest are the platform's.
      this.logger.warn(`platform charge allowance spent jobId=${call.jobId} step=${call.category}`);
      return this.uncharged(work);
    }
    const { charge, open } = placed;
    switch (open.kind) {
      case HighlightFixedOpenKind.PAUSED:
        // Mandatory work (OBSERVE) is never stopped for its extra share: the platform pays it.
        return HIGHLIGHT_PLATFORM_ABSORBED_ON_REFUSAL.includes(call.category)
          ? this.uncharged(work)
          : { kind: HighlightChargeOutcomeKind.PAUSED, reason: open.reason };
      case HighlightFixedOpenKind.CHARGED:
      case HighlightFixedOpenKind.FREE:
        // This request id was charged before (a retry or a repeat): the work runs, nothing more is charged.
        return this.uncharged(work);
      case HighlightFixedOpenKind.HELD:
        return this.workHeld(line, charge, open, work);
    }
  }

  /** The work under a hold: charged what the reply cost, or the hold given back and the key left free. */
  private async workHeld<TValue>(
    line: HighlightPlatformChargeLine,
    charge: HighlightFixedCharge,
    open: Extract<HighlightFixedOpen, { kind: HighlightFixedOpenKind.HELD }>,
    work: () => Promise<HighlightPlatformWork<TValue>>,
  ): Promise<HighlightChargeOutcome<TValue>> {
    let done: HighlightPlatformWork<TValue>;
    try {
      done = await work();
    } catch (error: unknown) {
      await this.fixed.abandon(open.ticket, open.hold);
      throw error;
    }
    const due = highlightDueMicroUsd(
      charge.amountMicroUsd,
      highlightPlatformDueMicroUsd(line, done.costMicroUsd, done.isUsable),
    );
    if (due === 0n) {
      // No ledger row: the key stays free, and the hold is given back.
      await this.fixed.abandon(open.ticket, open.hold);
      return { kind: HighlightChargeOutcomeKind.COMPLETED, value: done.value, chargedMicroUsd: 0n };
    }
    return this.fixed.settleWork({
      charge,
      ticket: open.ticket,
      hold: open.hold,
      heldAtMs: open.heldAtMs,
      value: done.value,
      due,
    });
  }

  private async uncharged<TValue>(
    work: () => Promise<HighlightPlatformWork<TValue>>,
  ): Promise<HighlightChargeOutcome<TValue>> {
    const done = await work();
    return { kind: HighlightChargeOutcomeKind.COMPLETED, value: done.value, chargedMicroUsd: 0n };
  }

  /**
   * The step's charge line from the job as it was quoted: its plan, its pinned policy, its size and
   * its lead pick's rate. Null when the platform pays (a Free job, no picks). A price that cannot be
   * read is a meter that cannot answer: nothing is sent.
   */
  private async lineOf(
    call: HighlightPlatformCall,
  ): Promise<{ line: HighlightPlatformChargeLine; policyVersion: number } | null> {
    const facts = await this.repository.findQuoteFacts(call.jobId);
    if (facts?.userId !== call.userId) throw new HighlightLeaseLostError();
    if (isHighlightPlatformPaidPlan(facts.planSlug)) return null;
    const lead = [...facts.models].sort((a, b) => a.position - b.position).at(0);
    if (lead === undefined) return null;
    const { config } = await this.policy.byVersion(facts.policyVersion);
    const leadRate = await this.pricing.rateFor(lead.provider, lead.model);
    if (leadRate?.isPriced !== true || leadRate.isFallbackRate) {
      throw new HighlightMeterUnavailableError();
    }
    const platform = await highlightPlatformRatesOf(
      config.platformModelChains,
      (connector, model) => this.pricing.rateFor(connector, model),
    );
    const quote = highlightPlatformQuote(
      {
        clipCount: facts.clipCount,
        sourceDurationMs: facts.durationMs,
        clipMinMs: facts.clipMinMs,
        clipMaxMs: facts.clipMaxMs,
      },
      leadRate,
      platform,
      highlightWithRetries,
    );
    const share =
      call.category === HighlightPlatformChargeCategory.SWEEP
        ? highlightSweepShare(facts.durationMs)
        : HIGHLIGHT_WHOLE_CALL_SHARE;
    return {
      line: highlightPlatformChargeLine(quote[call.category], share),
      policyVersion: facts.policyVersion,
    };
  }
}
