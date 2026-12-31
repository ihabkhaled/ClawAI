import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  type DeepResearchMoneyView,
  type DeepResearchOptionCap,
  DeepResearchPriceLineKey,
  type DeepResearchQuoteAnswer,
  type DeepResearchTopUpRange,
} from '@claw/shared-types';

import { BusinessException } from '../../../common/errors';
import { utcMonthKey } from '../../../common/utilities/period-key.utility';
import { DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL } from '../constants/deep-research-eligibility-reason.constants';
import { DEEP_RESEARCH_IMPLEMENTED_OPTIONS } from '../constants/deep-research-price-policy.constants';
import { DeepResearchAdmissionState } from '../../../generated/prisma';
import { DeepResearchStartRefusal } from '../enums/deep-research-start-policy.enum';
import { DeepResearchAdmissionRepository } from '../repositories/deep-research-admission.repository';
import {
  type DeepResearchAdmissionRow,
  type DeepResearchContext,
} from '../types/deep-research-allowance.types';
import { type DeepResearchOptionSpec } from '../types/deep-research-quote.types';
import {
  type DeepResearchMoneyFacts,
  type DeepResearchStoredLine,
  type DeepResearchWalletAsk,
  type DeepResearchWalletDecision,
  type DeepResearchWalletEnd,
  type DeepResearchWalletFacts,
  type DeepResearchWalletStart,
} from '../types/deep-research-wallet.types';
import { readDeepResearchLimits } from '../utilities/deep-research-limits.utility';
import { readDeepResearchPriceRule } from '../utilities/deep-research-price-rule.utility';
import {
  affordableLimit,
  matchesOffer,
  offeredOptions,
  topUpRangeOf,
} from '../utilities/deep-research-quote.utility';
import {
  isSecondLimitInRange,
  paymentModeOf,
  safetyLimitRefusal,
  startEligibility,
} from '../utilities/deep-research-start-policy.utility';
import {
  endOfWalletJob,
  freezeTerms,
  moneyViewOf,
  optionCapsOf,
  splitIntoLines,
} from '../utilities/deep-research-wallet.utility';
import { reportRetentionDaysOf } from '../utilities/deep-research-retention.utility';
import { DeepResearchCreditService } from './deep-research-credit.service';

/**
 * The rule under which a job is paid from credit up to a limit its user accepted: who may start, the terms copied to
 * the job, what a finished job keeps, and the money its owner sees. It reads and computes; the allowance service
 * moves the money. No monthly count and no flat price exist here.
 */
@Injectable()
export class DeepResearchWalletService {
  private readonly logger = new Logger(DeepResearchWalletService.name);
  protected readonly implementedOptions: readonly DeepResearchOptionSpec[] =
    DEEP_RESEARCH_IMPLEMENTED_OPTIONS;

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
    const { dailyChargeCapMicroUsd, minTopUpMicroUsd } = readDeepResearchLimits(this.tunables);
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
    const lines = this.sellableLines(ask, context, budget, minTopUpMicroUsd);
    if (!Array.isArray(lines)) return refused(lines);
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
          start: { terms: this.termsOf(budget, rule, context), lines, dailyChargeCapMicroUsd },
          refusal: null,
        }
      : refused(limited);
  }

  /** The budget split into its lines, or why this start cannot be sold. */
  private sellableLines(
    ask: DeepResearchWalletAsk,
    context: DeepResearchContext,
    budget: bigint,
    minTopUpMicroUsd: bigint,
  ): NonNullable<ReturnType<typeof splitIntoLines>> | DeepResearchStartRefusal {
    if (!isSecondLimitInRange(ask, context.budget, minTopUpMicroUsd)) {
      return DeepResearchStartRefusal.BUDGET_OUT_OF_RANGE;
    }
    const chosen = ask.options ?? [];
    const lines = splitIntoLines(budget, chosen);
    return lines === null
      ? DeepResearchStartRefusal.BUDGET_OUT_OF_RANGE
      : (this.optionRefusal(chosen, lines, context.budget.minMicroUsd) ?? lines);
  }

  /** What is frozen on the admission: the price terms, and how long the report will be kept. */
  private termsOf(
    budget: bigint,
    rule: Parameters<typeof freezeTerms>[1],
    context: DeepResearchContext,
  ): DeepResearchWalletStart['terms'] {
    return {
      ...freezeTerms(budget, rule),
      reportRetentionDays: reportRetentionDaysOf(context.startPlan, this.tunables),
    };
  }

  /** Why the chosen options cannot be sold inside this budget, or null. */
  private optionRefusal(
    chosen: NonNullable<DeepResearchWalletAsk['options']>,
    lines: NonNullable<ReturnType<typeof splitIntoLines>>,
    minMicroUsd: number,
  ): DeepResearchStartRefusal | null {
    if (!matchesOffer(chosen, offeredOptions(this.tunables, this.implementedOptions))) {
      return DeepResearchStartRefusal.OPTIONS_CHANGED;
    }
    // Options are paid on top of the smallest job, never out of it.
    const base = lines.find((line) => line.lineKey === DeepResearchPriceLineKey.BASE);
    return chosen.length > 0 && (base?.priceMicroUsd ?? 0n) < BigInt(minMicroUsd)
      ? DeepResearchStartRefusal.BUDGET_OUT_OF_RANGE
      : null;
  }

  /** What this person can start now: the options on sale and the limits they can accept. Reads only. */
  async quote(context: DeepResearchContext): Promise<DeepResearchQuoteAnswer> {
    if (context.subject.isAdmin || context.pricePolicyVersion === null) {
      return { quote: null, reason: null };
    }
    const refused = (refusal: DeepResearchStartRefusal): DeepResearchQuoteAnswer => ({
      quote: null,
      // oxlint-disable-next-line security/detect-object-injection -- a closed enum names a row of our own table
      reason: DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL[refusal],
    });
    const blocked = startEligibility(context.subject, context.startPlan);
    if (blocked !== null) return refused(blocked);
    const rule = readDeepResearchPriceRule(this.tunables);
    const { dailyChargeCapMicroUsd } = readDeepResearchLimits(this.tunables);
    if (rule === null || dailyChargeCapMicroUsd === null) {
      return refused(DeepResearchStartRefusal.PRICE_POLICY_NOT_SET);
    }
    const { userId } = context.subject;
    const [chargedTodayMicroUsd, creditAvailableMicroUsd] = await Promise.all([
      this.admissions.walletChargedToday(userId, utcMonthKey(context.now), context.now),
      this.credit.availableMicroUsd(userId),
    ]);
    const limit = affordableLimit({
      range: context.budget,
      creditAvailableMicroUsd,
      chargedTodayMicroUsd,
      dailyChargeCapMicroUsd,
    });
    if (limit === null) {
      return refused(
        creditAvailableMicroUsd < BigInt(context.budget.minMicroUsd)
          ? DeepResearchStartRefusal.NOT_ENOUGH_CREDIT
          : DeepResearchStartRefusal.DAILY_CHARGE_LIMIT,
      );
    }
    return {
      quote: {
        policyVersion: context.pricePolicyVersion,
        options: offeredOptions(this.tunables, this.implementedOptions),
        limit,
        creditAvailableMicroUsd: Number(creditAvailableMicroUsd),
        retentionDays: reportRetentionDaysOf(context.startPlan, this.tunables),
      },
      reason: null,
    };
  }

  /** The most each added option of a job may spend, from the terms frozen on its row. */
  async optionCaps(row: DeepResearchAdmissionRow): Promise<DeepResearchOptionCap[]> {
    const { lines } = await this.admissions.findPriceLines(row);
    return optionCapsOf(row, lines);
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
    return view === null || row.state !== DeepResearchAdmissionState.ACTIVE
      ? view
      : { ...view, topUp: await this.topUpRange(row, BigInt(view.limitMicroUsd)) };
  }

  /** What this running job could be topped up by now. Only a hint for the screen: the top-up checks again. */
  private async topUpRange(
    row: DeepResearchAdmissionRow,
    limitMicroUsd: bigint,
    now: Date = new Date(),
  ): Promise<DeepResearchTopUpRange | null> {
    const limits = readDeepResearchLimits(this.tunables);
    const { dailyChargeCapMicroUsd, maxBudgetMicroUsd } = limits;
    if (dailyChargeCapMicroUsd === null || maxBudgetMicroUsd === null) return null;
    const [applied, chargedTodayMicroUsd, creditMicroUsd] = await Promise.all([
      this.admissions.appliedTopUpCount(row),
      this.admissions.walletChargedToday(row.userId, utcMonthKey(now), now),
      this.credit.availableMicroUsd(row.userId),
    ]);
    return applied >= limits.maxExtensionsPerJob
      ? null
      : topUpRangeOf({
          limitMicroUsd,
          minTopUpMicroUsd: limits.minTopUpMicroUsd,
          maxBudgetMicroUsd,
          leftTodayMicroUsd: dailyChargeCapMicroUsd - chargedTodayMicroUsd,
          creditMicroUsd,
        });
  }
}
