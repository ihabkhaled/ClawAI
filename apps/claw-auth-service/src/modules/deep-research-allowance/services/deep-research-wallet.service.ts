import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type DeepResearchMoneyView } from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { utcMonthKey } from '../../../common/utilities/period-key.utility';
import { DeepResearchStartRefusal } from '../enums/deep-research-start-policy.enum';
import { DeepResearchAdmissionRepository } from '../repositories/deep-research-admission.repository';
import {
  type DeepResearchAdmissionRow,
  type DeepResearchContext,
} from '../types/deep-research-allowance.types';
import {
  type DeepResearchMoneyFacts,
  type DeepResearchStoredLine,
  type DeepResearchWalletAsk,
  type DeepResearchWalletDecision,
  type DeepResearchWalletEnd,
  type DeepResearchWalletFacts,
} from '../types/deep-research-wallet.types';
import { readDeepResearchLimits } from '../utilities/deep-research-limits.utility';
import { readDeepResearchPriceRule } from '../utilities/deep-research-price-rule.utility';
import {
  paymentModeOf,
  safetyLimitRefusal,
  startEligibility,
} from '../utilities/deep-research-start-policy.utility';
import {
  endOfWalletJob,
  freezeTerms,
  moneyViewOf,
  splitIntoLines,
} from '../utilities/deep-research-wallet.utility';
import { DeepResearchCreditService } from './deep-research-credit.service';

/**
 * The rule under which a job is paid from credit up to a limit its user accepted: who may start, the terms copied to
 * the job, what a finished job keeps, and the money its owner sees. It reads and computes; the allowance service
 * moves the money. No monthly count and no flat price exist here.
 */
@Injectable()
export class DeepResearchWalletService {
  private readonly logger = new Logger(DeepResearchWalletService.name);

  constructor(
    private readonly tunables: CachedSettingsReader,
    private readonly credit: DeepResearchCreditService,
    private readonly admissions: DeepResearchAdmissionRepository,
  ) {}

  /** May this start go on, and under which terms. Reads only: nothing is claimed, held or written on a refusal. */
  async decide(
    ask: DeepResearchWalletAsk,
    context: DeepResearchContext,
  ): Promise<DeepResearchWalletDecision> {
    const refused = (refusal: DeepResearchStartRefusal): DeepResearchWalletDecision => ({
      start: null,
      refusal,
    });
    const blocked = startEligibility(context.subject, context.startPlan);
    if (blocked !== null) return refused(blocked);
    const rule = readDeepResearchPriceRule(this.tunables);
    const { dailyChargeCapMicroUsd } = readDeepResearchLimits(this.tunables);
    if (rule === null || dailyChargeCapMicroUsd === null) {
      this.logger.error('start refused: the price rule or the daily limit is not set');
      return refused(DeepResearchStartRefusal.PRICE_POLICY_NOT_SET);
    }
    const { payment, refusal } = paymentModeOf({
      isAdmin: false,
      terms: rule,
      budgetMicroUsd: ask.budgetMicroUsd,
      range: context.budget,
    });
    if (refusal !== null) return refused(refusal);
    const budget = BigInt(ask.budgetMicroUsd ?? 0);
    const lines = splitIntoLines(budget, ask.options ?? []);
    if (lines === null) return refused(DeepResearchStartRefusal.BUDGET_OUT_OF_RANGE);
    const { userId } = context.subject;
    const [chargedTodayMicroUsd, creditAvailableMicroUsd] = await Promise.all([
      this.admissions.walletChargedToday(userId, utcMonthKey(context.now), context.now),
      this.credit.availableMicroUsd(userId),
    ]);
    const limited = safetyLimitRefusal({
      payment,
      chargedTodayMicroUsd,
      dailyChargeCapMicroUsd,
      creditAvailableMicroUsd,
    });
    return limited === null
      ? {
          start: { terms: freezeTerms(budget, rule), lines, dailyChargeCapMicroUsd },
          refusal: null,
        }
      : refused(limited);
  }

  /** What an ended job keeps. Throws before anything is stored when it cannot be worked out: the job stays owed. */
  priceEnd(
    row: DeepResearchAdmissionRow,
    facts: DeepResearchWalletFacts,
    stored: readonly DeepResearchStoredLine[],
    toppedUpMicroUsd: bigint,
  ): DeepResearchWalletEnd {
    const end = endOfWalletJob({ row, stored, toppedUpMicroUsd, facts });
    if (end === null) {
      this.logger.error(`settle ALERT facts do not add up; request=${row.requestId} stays owed`);
      throw new BusinessException(
        'This Deep research request cannot be settled with these facts',
        'DEEP_RESEARCH_SETTLE_FACTS_INVALID',
        HttpStatus.CONFLICT,
      );
    }
    if (end.overrunCostMicroUsd > 0n) {
      // Money is held before every call, so passing a line's cap means that guard failed. The user never pays it.
      this.logger.error(`settle ALERT spend above a price line request=${row.requestId}`);
    }
    return end;
  }

  /** The money of one job as its owner sees it; null when it cannot be worked out. */
  async moneyView(
    row: DeepResearchAdmissionRow,
    facts: DeepResearchMoneyFacts,
  ): Promise<DeepResearchMoneyView | null> {
    const { lines, toppedUpMicroUsd } = await this.admissions.findPriceLines(row);
    const view = moneyViewOf({ row, stored: lines, toppedUpMicroUsd, facts });
    if (view === null) this.logger.warn(`no money view request=${row.requestId}`);
    return view;
  }
}
