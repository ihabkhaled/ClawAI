import { DeepResearchReuseBlock } from '../enums/deep-research-reuse.enum';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  type DeepResearchBudgetTerms,
  DeepResearchJobSize,
  type DeepResearchLineFacts,
  type DeepResearchMoneyView,
  type DeepResearchOptionCap,
  type DeepResearchQuoteAnswer,
  type DeepResearchQuoteLine,
  type DeepResearchSettleCause,
  DeepResearchSettlement,
} from '@claw/shared-types';

import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { utcMonthKey } from '../../../common/utilities/period-key.utility';
import {
  DeepResearchAdmissionBilling,
  DeepResearchAdmissionState,
  DeepResearchExtensionState,
  PlanFeatureKey,
  PlanFeatureWindow,
} from '../../../generated/prisma';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { CreditWalletService } from '../../credit/services/credit-wallet.service';
import { FeatureUsageRepository } from '../../quota/repositories/feature-usage.repository';
import { type FeatureAllowanceSnapshot } from '../../quota/types/quota.types';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import {
  DEEP_RESEARCH_MS_PER_SECOND,
  DEEP_RESEARCH_NO_EFFECT as NO_EFFECT,
} from '../constants/deep-research-allowance.constants';
import {
  DEEP_RESEARCH_ADMISSION_REASON_BY_REFUSAL,
  DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL,
} from '../constants/deep-research-eligibility-reason.constants';
import {
  DeepResearchStartRefusal,
  DeepResearchWalletActivation,
} from '../enums/deep-research-start-policy.enum';
import { DeepResearchAdmissionRepository } from '../repositories/deep-research-admission.repository';
import {
  type DeepResearchAdmissionRow,
  type DeepResearchCharges,
  type DeepResearchClaim,
  type DeepResearchContext,
  type DeepResearchExtras,
  type DeepResearchMoney,
  type DeepResearchOwnedClaim,
  type DeepResearchPlanFacts,
  type DeepResearchSettleResult,
  type DeepResearchSideEffect,
} from '../types/deep-research-allowance.types';
import { type DeepResearchWalletFacts } from '../types/deep-research-wallet.types';
import {
  acceptedCapOf,
  budgetInRange,
  budgetKeepOf,
  budgetSpendCap,
  chargedBillingOf,
  creditRequestIdFor,
  featureRequestIdFor,
  gateRefusal,
  monthCaps,
  settleBatchKeyFor,
  sleep,
  toAdmissionResult,
  toAllowanceSnapshot,
  toBudgetTerms,
} from '../utilities/deep-research-decision.utility';
import { DeepResearchCreditService } from './deep-research-credit.service';
import { DeepResearchExtensionService } from './deep-research-extension.service';
import { DeepResearchPricePolicyService } from './deep-research-price-policy.service';
import { DeepResearchSubjectService } from './deep-research-subject.service';
import { DeepResearchWalletService } from './deep-research-wallet.service';

/** A released request is NOT here: it is decided afresh, as a new attempt (CONTRACTS section 3). */
const REPLAYABLE: ReadonlySet<DeepResearchAdmissionState> = new Set([
  DeepResearchAdmissionState.ACTIVE,
  DeepResearchAdmissionState.CONSUMED,
]);

/**
 * Who may start a Deep research job and what pays for it (ADR-307, rule 46).
 *
 * Decision order: administrator, plan (off / unreadable), Free guards, the monthly included count,
 * the user's consent, the user's credit. A job is paid by exactly one of the count, the credit or
 * nothing, never two: a PAID job never takes an included slot and an INCLUDED job never touches credit.
 *
 * Idempotent on `(userId, requestId)`: the `deep_research_admissions` row is the memory. The first
 * caller claims it (unique key); a concurrent caller with the same id waits for the answer; a caller
 * after settlement gets the settled answer and nothing is held again. Only INCLUDED, PAID and EXEMPT
 * answers are remembered as holds: NEEDS_CONSENT keeps just the quoted price, REFUSED keeps nothing.
 */
@Injectable()
export class DeepResearchAllowanceService {
  private readonly logger = new Logger(DeepResearchAllowanceService.name);

  constructor(
    private readonly users: AuthRepository,
    private readonly subjects: DeepResearchSubjectService,
    private readonly usage: FeatureUsageRepository,
    private readonly admissions: DeepResearchAdmissionRepository,
    private readonly credit: DeepResearchCreditService,
    private readonly wallets: CreditWalletService,
    private readonly tunables: CachedSettingsReader,
    private readonly policies: DeepResearchPricePolicyService,
    private readonly walletRule: DeepResearchWalletService,
    private readonly extensions: DeepResearchExtensionService,
  ) {}

  async admit(
    input: {
      userId: string;
      requestId: string;
      confirmedPaid: boolean;
      budgetMicroUsd?: number;
      /** The newest price rule the caller can run; absent = only the older ones. */
      pricePolicyVersion?: number;
      /** The options the user added; read only under the wallet rule. */
      options?: DeepResearchQuoteLine[];
      /** The second whole budget the user accepted; read only under the wallet rule. */
      secondLimitMicroUsd?: number;
    },
    now: Date = new Date(),
  ): Promise<DeepResearchAdmissionResult> {
    const context = await this.resolveContext(input.userId, now, input.pricePolicyVersion);
    const prior = await this.priorAnswer(input, context);
    if (prior !== null) return prior;
    if (context.subject.isAdmin) {
      return this.admitExempt(input, context);
    }
    if (context.pricePolicyVersion !== null) return this.admitWallet(input, context);
    if (await this.startsClosed(context)) {
      return this.refuse(context, DeepResearchAdmissionReason.PLAN_UNREADABLE);
    }
    const { facts } = context;
    const refusal = this.refusalBeforeClaim(input.budgetMicroUsd, context, now);
    if (refusal !== null || facts === null) {
      return this.refuse(context, refusal ?? DeepResearchAdmissionReason.PLAN_UNREADABLE);
    }
    const claim = await this.claim(input, context, facts);
    return claim.kind === 'replay'
      ? this.replay(claim.row, context)
      : this.decideOwned(input, context, facts, claim);
  }

  /**
   * After the cutover the older rule admits nobody: not the monthly count, the flat price, a bought budget, Free or
   * a trial. A start that can only use it is refused before anything is claimed, with the word every caller already
   * reads as "not now, nothing was taken". An administrator is never counted or charged and is decided before this.
   */
  private async startsClosed(context: DeepResearchContext): Promise<boolean> {
    if (context.pricePolicyVersion !== null || !(await this.policies.isOlderRuleOver())) {
      return false;
    }
    this.logger.warn(
      'start refused: the older price rule is over and this caller can use no other',
    );
    return true;
  }

  /** The stored answer of a request that already has one (a replay), or null for a new request. */
  private async priorAnswer(
    input: { userId: string; requestId: string },
    context: DeepResearchContext,
  ): Promise<DeepResearchAdmissionResult | null> {
    const existing = await this.admissions.find(input.userId, input.requestId);
    if (existing?.tombstone === true) throw this.requestReleased();
    return existing !== null && REPLAYABLE.has(existing.state)
      ? this.replay(existing, context)
      : null;
  }

  /**
   * Why this person may not start at all, decided before anything is claimed or held: an unreadable plan,
   * the Free guards, or a bought budget outside the registry's range (the browser's range is only a convenience).
   */
  private refusalBeforeClaim(
    budgetMicroUsd: number | undefined,
    context: DeepResearchContext,
    now: Date,
  ): DeepResearchAdmissionReason | null {
    if (context.facts === null) return DeepResearchAdmissionReason.PLAN_UNREADABLE;
    const gate = gateRefusal(
      context.subject,
      context.facts,
      now,
      this.tunables.get(authSettingsRegistry.settings.deepResearchFreeMinAccountAgeHours),
    );
    if (gate !== null) return gate;
    return budgetMicroUsd !== undefined && !budgetInRange(budgetMicroUsd, context.budget)
      ? DeepResearchAdmissionReason.BUDGET_OUT_OF_RANGE
      : null;
  }

  async settle(
    input: {
      userId: string;
      requestId: string;
      settlement: DeepResearchSettlement;
      spentMicroUsd?: number;
      /** The price rule the caller ran the job by; absent = the older ones. */
      pricePolicyVersion?: number;
      /** Why a wallet job ended and what each part used. */
      cause?: DeepResearchSettleCause;
      lines?: DeepResearchLineFacts[];
      cancelledAt?: string;
    },
    now: Date = new Date(),
  ): Promise<DeepResearchSettleResult> {
    const row = await this.admissions.find(input.userId, input.requestId);
    const releasing = input.settlement === DeepResearchSettlement.RELEASE;
    if (row === null || DeepResearchAllowanceService.isUndecided(row)) {
      return this.settleUndecided(row, input, now);
    }
    if (row.state === DeepResearchAdmissionState.RELEASED)
      return this.settleReleased(row, input, now);
    // Before the state moves: afterwards the row would read as settled and nobody would come back for its money.
    if (!releasing) this.policies.assertConsumable(row, input.pricePolicyVersion);
    const target = releasing
      ? DeepResearchAdmissionState.RELEASED
      : DeepResearchAdmissionState.CONSUMED;
    return this.endAndApply(row, input, target, now);
  }

  /** Moves the row to its end and runs the side effect that goes with it. */
  private async endAndApply(
    row: DeepResearchAdmissionRow,
    input: Parameters<DeepResearchAllowanceService['settle']>[0],
    target: Parameters<DeepResearchAllowanceService['moveToEnd']>[1],
    now: Date,
  ): Promise<DeepResearchSettleResult> {
    const releasing = input.settlement === DeepResearchSettlement.RELEASE;
    const facts = releasing ? null : this.policies.factsOf(row, input, now);
    const moved = await this.moveToEnd(row, target, { facts, spent: input.spentMicroUsd }, now);
    // A bought budget is read again: what it keeps was stored when it ended, and only that amount counts.
    const current =
      moved && typeof row.budgetMicroUsd !== 'bigint'
        ? { ...row, state: target }
        : await this.reread(row);
    if (current.state === DeepResearchAdmissionState.RELEASED && !releasing) {
      return this.settleReleased(current, input, now);
    }
    // The side effect runs for the winner and, to heal a crash between the state change and the
    // effect, again for a repeat of the same settlement. Each effect is idempotent by itself.
    const effect =
      current.state === target
        ? await this.applySideEffect(current, input.settlement, now, input.spentMicroUsd)
        : NO_EFFECT;
    return this.settleResult(current, input.settlement, moved, effect);
  }

  /**
   * A row that was given back stays given back, whatever the caller asks for now: a report that arrived while the
   * refund was still moving must not end the retries that bring the money home. Every step is idempotent.
   */
  private async settleReleased(
    row: DeepResearchAdmissionRow,
    input: { settlement: DeepResearchSettlement },
    now: Date,
  ): Promise<DeepResearchSettleResult> {
    const effect = await this.applySideEffect(row, DeepResearchSettlement.RELEASE, now);
    return this.settleResult(row, input.settlement, false, effect);
  }

  /** True for the one caller that ended the row. A wallet job is priced from its facts, inside that write. */
  private async moveToEnd(
    row: DeepResearchAdmissionRow,
    target: typeof DeepResearchAdmissionState.CONSUMED | typeof DeepResearchAdmissionState.RELEASED,
    used: { facts: DeepResearchWalletFacts | null; spent: number | undefined },
    now: Date,
  ): Promise<boolean> {
    const { facts, spent } = used;
    if (row.state !== DeepResearchAdmissionState.ACTIVE) return false;
    return facts === null
      ? this.endAdmission(row, target, spent, now)
      : this.admissions.settleWallet(row, now, (lines, toppedUp) =>
          this.walletRule.priceEnd(row, facts, lines, toppedUp),
        );
  }

  /** ACTIVE to its end. A bought budget that delivered stores what it keeps in the same transaction. */
  private async endAdmission(
    row: DeepResearchAdmissionRow,
    target: typeof DeepResearchAdmissionState.CONSUMED | typeof DeepResearchAdmissionState.RELEASED,
    spentMicroUsd: number | undefined,
    now: Date,
  ): Promise<boolean> {
    const budget = row.budgetMicroUsd;
    return target === DeepResearchAdmissionState.CONSUMED && typeof budget === 'bigint'
      ? this.admissions.settleBudget(row, now, (toppedUp) =>
          budgetKeepOf(row, budget + toppedUp, spentMicroUsd),
        )
      : this.admissions.settle(row.id, target, now);
  }

  /** What the research page and the usage page show. Read-only. */
  async snapshot(userId: string, now: Date = new Date()): Promise<DeepResearchAllowanceSnapshot> {
    const context = await this.resolveContext(userId, now);
    const money = await this.peekMoney(userId, context.priceMicroUsd);
    const terms = toBudgetTerms(context.budget);
    if (context.subject.isAdmin) return this.adminSnapshot(userId, context, money, terms);
    const { facts } = context;
    if (facts === null) {
      return toAllowanceSnapshot({
        size: DeepResearchJobSize.STANDARD,
        limit: null,
        used: 0,
        exempt: false,
        blockedBy: DeepResearchAdmissionReason.PLAN_UNREADABLE,
        money,
        terms,
      });
    }
    const used = await this.includedUsed(userId, context.monthKey);
    const gate = await this.blockedForNow(context, facts, now);
    const full = facts.limit !== null && used >= facts.limit;
    // The cheapest way to buy one more: the flat price, or the smallest budget the registry allows.
    const cheapest = BigInt(Math.min(Number(money.priceMicroUsd), context.budget.minMicroUsd));
    const broke = full && money.creditAvailableMicroUsd < cheapest;
    return toAllowanceSnapshot({
      size: facts.size,
      limit: facts.limit,
      used,
      exempt: false,
      blockedBy: gate ?? (broke ? DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT : null),
      money,
      maxCostMicroUsd: facts.maxCostMicroUsd,
      terms,
    });
  }

  /** Why this person cannot start at all now, whatever count or credit is left; null when nothing stands in the way. */
  private async blockedForNow(
    context: DeepResearchContext,
    facts: DeepResearchPlanFacts,
    now: Date,
  ): Promise<DeepResearchAdmissionReason | null> {
    return (await this.startsClosed(context))
      ? DeepResearchAdmissionReason.PLAN_UNREADABLE
      : gateRefusal(
          context.subject,
          facts,
          now,
          this.tunables.get(authSettingsRegistry.settings.deepResearchFreeMinAccountAgeHours),
        );
  }

  /** Administrators are never counted against a limit or charged: they only see how many they ran. */
  private async adminSnapshot(
    userId: string,
    context: DeepResearchContext,
    money: DeepResearchMoney,
    terms: DeepResearchBudgetTerms,
  ): Promise<DeepResearchAllowanceSnapshot> {
    const used = await this.admissions.countMonth(
      userId,
      context.monthKey,
      DeepResearchAdmissionBilling.EXEMPT,
    );
    return toAllowanceSnapshot({
      size: DeepResearchJobSize.LARGE,
      limit: null,
      used,
      exempt: true,
      blockedBy: null,
      money,
      terms,
    });
  }

  /** The usage page row (used, limit, remaining) in the shape of every other metered feature. */
  async usageRow(userId: string): Promise<FeatureAllowanceSnapshot> {
    const view = await this.snapshot(userId);
    return {
      feature: PlanFeatureKey.DEEP_RESEARCH,
      allowed: view.exempt || view.blockedBy === null,
      limit: view.limit,
      used: view.used,
      remaining: view.remaining,
      window: PlanFeatureWindow.MONTH,
    };
  }

  /** What a start would offer this person now. Reads only: nothing is claimed, held or written. */
  async quote(
    input: { userId: string; pricePolicyVersion: number },
    now: Date = new Date(),
  ): Promise<DeepResearchQuoteAnswer> {
    return this.walletRule.quote(
      await this.resolveContext(input.userId, now, input.pricePolicyVersion),
    );
  }

  /** The money of a wallet job as its owner sees it; null for every other job and when it cannot be worked out. */
  async moneyView(input: {
    userId: string;
    requestId: string;
    pricePolicyVersion: number;
    heldCostMicroUsd: number;
    lines: DeepResearchLineFacts[];
  }): Promise<DeepResearchMoneyView | null> {
    const row = await this.admissions.find(input.userId, input.requestId);
    if (row === null) throw this.requestUnknown();
    if (
      row.billing !== DeepResearchAdmissionBilling.WALLET ||
      DeepResearchAllowanceService.isUndecided(row)
    ) {
      return null;
    }
    this.policies.assertConsumable(row, input.pricePolicyVersion);
    return this.walletRule.moneyView(row, input);
  }

  // ── wallet rule ───────────────────────────────────────────────────────────

  /**
   * A start paid from credit up to a limit the user accepts. No limit named, or not confirmed, asks and writes
   * nothing: it never falls back to an included slot or the flat price.
   */
  private async admitWallet(
    input: {
      userId: string;
      requestId: string;
      confirmedPaid: boolean;
      budgetMicroUsd?: number;
      options?: DeepResearchQuoteLine[];
      secondLimitMicroUsd?: number;
    },
    context: DeepResearchContext,
  ): Promise<DeepResearchAdmissionResult> {
    const { start, refusal } = await this.walletRule.decide(input, context);
    if (refusal !== null) return this.walletAnswer(input, context, refusal);
    if (!input.confirmedPaid) {
      return this.walletAnswer(input, context, DeepResearchStartRefusal.BUDGET_NEEDED);
    }
    const claim = await this.claim(input, context, context.facts);
    if (claim.kind === 'replay') return this.replay(claim.row, context);
    const { row } = claim;
    const creditRequestId = creditRequestIdFor(row);
    const charged = await this.credit.charge({
      userId: input.userId,
      creditRequestId,
      priceMicroUsd: start.terms.budgetMicroUsd,
      since: row.createdAt,
    });
    if (charged === null) {
      await this.admissions.dropClaim(row);
      return this.walletAnswer(input, context, DeepResearchStartRefusal.NOT_ENOUGH_CREDIT);
    }
    const done = await this.admissions.activateWallet(
      row,
      { creditRequestId, chargedMicroUsd: charged, start },
      context.now,
    );
    if (done === DeepResearchWalletActivation.ACTIVE) {
      return this.replay(await this.reread(row), context);
    }
    if (done === DeepResearchWalletActivation.OVER_DAILY_LIMIT) {
      await this.giveUpOverLimit(row, context.now);
      return this.walletAnswer(input, context, DeepResearchStartRefusal.DAILY_CHARGE_LIMIT);
    }
    // A slow owner whose claim was taken over: give back what it took itself and answer 409.
    await this.credit.refund({ userId: input.userId, creditRequestId, since: row.createdAt });
    throw this.inProgress();
  }

  /** The claim is given up first, so the charge returns through the one path every ended claim uses. */
  private async giveUpOverLimit(row: DeepResearchAdmissionRow, now: Date): Promise<void> {
    if (await this.admissions.abandonStale(row, now)) {
      await this.applySideEffect(
        { ...row, state: DeepResearchAdmissionState.RELEASED },
        DeepResearchSettlement.RELEASE,
        now,
      );
    }
  }

  private async walletAnswer(
    input: { userId: string; budgetMicroUsd?: number },
    context: DeepResearchContext,
    refusal: DeepResearchStartRefusal,
  ): Promise<DeepResearchAdmissionResult> {
    const asks = refusal === DeepResearchStartRefusal.BUDGET_NEEDED;
    return toAdmissionResult({
      outcome: asks
        ? DeepResearchAdmissionOutcome.NEEDS_CONSENT
        : DeepResearchAdmissionOutcome.REFUSED,
      // oxlint-disable-next-line security/detect-object-injection -- a closed enum names a row of our own table
      reason: DEEP_RESEARCH_ADMISSION_REASON_BY_REFUSAL[refusal],
      // oxlint-disable-next-line security/detect-object-injection -- a closed enum names a row of our own table
      eligibility: DEEP_RESEARCH_ELIGIBILITY_REASON_BY_REFUSAL[refusal],
      size: context.facts?.size ?? DeepResearchJobSize.STANDARD,
      limit: null,
      used: 0,
      money: await this.peekMoney(
        input.userId,
        BigInt(input.budgetMicroUsd ?? context.budget.minMicroUsd),
      ),
      terms: toBudgetTerms(context.budget),
      pricePolicyVersion: context.pricePolicyVersion,
    });
  }

  // ── decision ──────────────────────────────────────────────────────────────

  private async admitExempt(
    input: { userId: string; requestId: string },
    context: DeepResearchContext,
  ): Promise<DeepResearchAdmissionResult> {
    const claim = await this.claim(input, context, null);
    if (claim.kind === 'replay') return this.replay(claim.row, context);
    // Nothing is held for an administrator, so a lost claim has nothing to undo.
    if (
      !(await this.admissions.markActive(claim.row, {
        billing: DeepResearchAdmissionBilling.EXEMPT,
      }))
    ) {
      throw this.inProgress();
    }
    const used = await this.admissions.countMonth(
      input.userId,
      context.monthKey,
      DeepResearchAdmissionBilling.EXEMPT,
    );
    return toAdmissionResult({
      outcome: DeepResearchAdmissionOutcome.EXEMPT,
      reason: null,
      size: DeepResearchJobSize.LARGE,
      limit: null,
      used,
      money: await this.peekMoney(input.userId, context.priceMicroUsd),
      ...this.extras(context, null, null),
    });
  }

  private async decideOwned(
    input: { userId: string; requestId: string; confirmedPaid: boolean; budgetMicroUsd?: number },
    context: DeepResearchContext,
    facts: DeepResearchPlanFacts,
    claim: DeepResearchOwnedClaim,
  ): Promise<DeepResearchAdmissionResult> {
    // Buying a job with a budget never takes an included slot, even when slots are left: it is an extra job.
    if (input.budgetMicroUsd !== undefined) {
      const used = await this.includedUsed(input.userId, context.monthKey);
      return this.decidePaid(input, context, facts, claim, used);
    }
    const caps = monthCaps(facts, context.monthKey);
    const held = await this.usage.reserveWithinCaps(
      {
        userId: input.userId,
        planId: facts.planId,
        feature: PlanFeatureKey.DEEP_RESEARCH,
        window: PlanFeatureWindow.MONTH,
        periodKey: context.monthKey,
        requestId: featureRequestIdFor(input.requestId, claim.row.attempt),
      },
      caps,
    );
    if (held.held) {
      const active = await this.admissions.markActive(claim.row, {
        billing: DeepResearchAdmissionBilling.INCLUDED,
        featureUsageId: held.record.id,
      });
      if (!active) {
        // A slow owner whose claim was taken over: give back the slot it took itself and answer 409.
        await this.usage.release(held.record.id);
        throw this.inProgress();
      }
      return toAdmissionResult({
        outcome: DeepResearchAdmissionOutcome.INCLUDED,
        reason: null,
        size: facts.size,
        limit: facts.limit,
        used: await this.includedUsed(input.userId, context.monthKey),
        money: await this.peekMoney(input.userId, context.priceMicroUsd),
        ...this.extras(context, facts, null),
      });
    }
    return this.decidePaid(input, context, facts, claim, held.used);
  }

  private async decidePaid(
    input: { userId: string; confirmedPaid: boolean; budgetMicroUsd?: number },
    context: DeepResearchContext,
    facts: DeepResearchPlanFacts,
    claim: DeepResearchOwnedClaim,
    used: number,
  ): Promise<DeepResearchAdmissionResult> {
    // A bought budget is the price: the whole budget is taken now and what the job did not use comes back.
    const budget = input.budgetMicroUsd === undefined ? null : BigInt(input.budgetMicroUsd);
    const price = budget ?? context.priceMicroUsd;
    const money: DeepResearchMoney = {
      priceMicroUsd: price,
      creditAvailableMicroUsd: await this.credit.availableMicroUsd(input.userId),
    };
    const answer = this.answerFor(context, facts, used, money, budget);
    if (money.creditAvailableMicroUsd < price) {
      await this.admissions.dropClaim(claim.row);
      return answer(
        DeepResearchAdmissionOutcome.REFUSED,
        DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT,
      );
    }
    // The user pays at most the price they were shown: a price that rose since the quote asks again.
    const consented =
      input.confirmedPaid && (claim.quotedMicroUsd === null || price <= claim.quotedMicroUsd);
    if (!consented) {
      if (!(await this.admissions.markQuoted(claim.row, price))) throw this.inProgress();
      return answer(DeepResearchAdmissionOutcome.NEEDS_CONSENT, null);
    }
    return this.chargeAndActivate(input, claim, price, budget, context.budget.marginBps, answer);
  }

  /** Charges the dollar, saves the answer under the claim's fence, and undoes the charge if the claim was lost. */
  private async chargeAndActivate(
    input: { userId: string },
    claim: DeepResearchOwnedClaim,
    price: bigint,
    budget: bigint | null,
    marginBps: number,
    answer: ReturnType<DeepResearchAllowanceService['answerFor']>,
  ): Promise<DeepResearchAdmissionResult> {
    const creditRequestId = creditRequestIdFor(claim.row);
    const charged = await this.credit.charge({
      userId: input.userId,
      creditRequestId,
      priceMicroUsd: price,
      since: claim.row.createdAt,
    });
    if (charged === null) {
      await this.admissions.dropClaim(claim.row);
      return answer(
        DeepResearchAdmissionOutcome.REFUSED,
        DeepResearchAdmissionReason.NO_CREDIT_OR_LIMIT,
      );
    }
    const active = await this.admissions.markActive(claim.row, {
      billing: chargedBillingOf(claim.row),
      creditRequestId,
      chargedMicroUsd: charged,
      ...(budget === null ? {} : { budgetMicroUsd: budget, budgetMarginBps: marginBps }),
    });
    if (!active) {
      // A slow owner whose claim was taken over: give back the dollar it took itself and answer 409.
      await this.credit.refund({
        userId: input.userId,
        creditRequestId,
        since: claim.row.createdAt,
      });
      throw this.inProgress();
    }
    return answer(DeepResearchAdmissionOutcome.PAID, null);
  }

  private answerFor(
    context: DeepResearchContext,
    facts: DeepResearchPlanFacts,
    used: number,
    money: DeepResearchMoney,
    budget: bigint | null,
  ): (
    outcome: DeepResearchAdmissionOutcome,
    reason: DeepResearchAdmissionReason | null,
  ) => DeepResearchAdmissionResult {
    return (outcome, reason) =>
      toAdmissionResult({
        outcome,
        reason,
        size: facts.size,
        limit: facts.limit,
        used,
        money,
        ...this.extras(
          context,
          facts,
          budget === null ? null : { amount: budget, marginBps: context.budget.marginBps },
        ),
      });
  }

  /** The answer for a job already admitted: the same outcome, with the counts as they are now. */
  private async replay(
    row: DeepResearchAdmissionRow,
    context: DeepResearchContext,
  ): Promise<DeepResearchAdmissionResult> {
    this.policies.assertCallerCanRun(row, context.callerPolicyVersion);
    const outcome = {
      [DeepResearchAdmissionBilling.INCLUDED]: DeepResearchAdmissionOutcome.INCLUDED,
      [DeepResearchAdmissionBilling.PAID]: DeepResearchAdmissionOutcome.PAID,
      [DeepResearchAdmissionBilling.EXEMPT]: DeepResearchAdmissionOutcome.EXEMPT,
      [DeepResearchAdmissionBilling.WALLET]: DeepResearchAdmissionOutcome.PAID,
    }[row.billing];
    const exempt = row.billing === DeepResearchAdmissionBilling.EXEMPT;
    const used = exempt
      ? await this.admissions.countMonth(
          row.userId,
          context.monthKey,
          DeepResearchAdmissionBilling.EXEMPT,
        )
      : await this.includedUsed(row.userId, context.monthKey);
    const paid = DeepResearchAllowanceService.tookMoney(row);
    // Neither an administrator's job nor a wallet job is counted against a monthly limit.
    const uncounted = exempt || row.billing === DeepResearchAdmissionBilling.WALLET;
    return toAdmissionResult({
      outcome,
      reason: null,
      size:
        row.size === DeepResearchJobSize.LARGE
          ? DeepResearchJobSize.LARGE
          : DeepResearchJobSize.STANDARD,
      limit: uncounted ? null : (context.facts?.limit ?? null),
      used,
      money: await this.peekMoney(row.userId, paid ? row.chargedMicroUsd : context.priceMicroUsd),
      ...this.extras(
        context,
        context.facts,
        typeof row.budgetMicroUsd === 'bigint'
          ? {
              amount: row.budgetMicroUsd,
              marginBps: row.budgetMarginBps ?? context.budget.marginBps,
            }
          : null,
      ),
      ...acceptedCapOf(row),
      ...(await this.optionCapsFieldOf(row)),
      pricePolicyVersion: row.pricePolicyVersion,
    });
  }

  /** Only a wallet job with options has caps; the field is absent for every other answer. */
  private async optionCapsFieldOf(
    row: DeepResearchAdmissionRow,
  ): Promise<{ optionCaps?: DeepResearchOptionCap[] }> {
    if (row.billing !== DeepResearchAdmissionBilling.WALLET) return {};
    const optionCaps = await this.walletRule.optionCaps(row);
    return optionCaps.length === 0 ? {} : { optionCaps };
  }

  private async refuse(
    context: DeepResearchContext,
    reason: DeepResearchAdmissionReason,
  ): Promise<DeepResearchAdmissionResult> {
    const limit = context.facts?.limit ?? null;
    return toAdmissionResult({
      outcome: DeepResearchAdmissionOutcome.REFUSED,
      reason,
      size: context.facts?.size ?? DeepResearchJobSize.STANDARD,
      limit,
      used:
        context.facts === null
          ? 0
          : await this.includedUsed(context.subject.userId, context.monthKey),
      money: await this.peekMoney(context.subject.userId, context.priceMicroUsd),
      ...this.extras(context, context.facts, null),
    });
  }

  /** The job's money cap, the budget held for it and the picker's range, as every answer carries them. */
  private extras(
    context: DeepResearchContext,
    facts: DeepResearchPlanFacts | null,
    bought: { amount: bigint; marginBps: number } | null,
  ): DeepResearchExtras {
    return {
      maxCostMicroUsd:
        bought === null
          ? (facts?.maxCostMicroUsd ?? null)
          : budgetSpendCap(bought.amount, bought.marginBps),
      budgetMicroUsd: bought?.amount ?? null,
      terms: toBudgetTerms(context.budget),
    };
  }

  // ── claim ─────────────────────────────────────────────────────────────────

  private async claim(
    input: { userId: string; requestId: string },
    context: DeepResearchContext,
    facts: DeepResearchPlanFacts | null,
  ): Promise<DeepResearchClaim> {
    const fresh = DeepResearchAllowanceService.freshClaim(context, facts);
    const deadline = Date.now() + this.claimTiming().waitMs;
    while (Date.now() < deadline) {
      if (await this.admissions.tryClaim({ ...input, ...fresh })) {
        return this.owned(input, null);
      }
      const row = await this.admissions.find(input.userId, input.requestId);
      if (row === null) continue;
      if (row.tombstone) throw this.requestReleased();
      if (REPLAYABLE.has(row.state)) return { kind: 'replay', row };
      const reused = await this.reuse(input, row, fresh, context);
      if (reused === DeepResearchReuseBlock.BUSY) {
        await this.waitForDecision(row, deadline);
      } else if (reused !== DeepResearchReuseBlock.LOST) {
        return reused;
      }
    }
    throw this.inProgress();
  }

  /**
   * Takes over a row that may be decided again: quoted, released, or a claim whose owner died. BUSY =
   * someone is deciding it right now; LOST = someone else took it over first.
   */
  private async reuse(
    input: { userId: string; requestId: string },
    row: DeepResearchAdmissionRow,
    fresh: ReturnType<typeof DeepResearchAllowanceService.freshClaim>,
    context: DeepResearchContext,
  ): Promise<DeepResearchClaim | DeepResearchReuseBlock> {
    // A row of a rule this image or this caller does not have is never restarted under another one.
    this.policies.assertCallerCanRun(row, context.callerPolicyVersion);
    const quoted = row.state === DeepResearchAdmissionState.QUOTED;
    let reusing = row;
    if (row.state === DeepResearchAdmissionState.PENDING) {
      if (!this.isStale(row, context.now)) return DeepResearchReuseBlock.BUSY;
      // The owner died (or is only slow): give the claim up first. After this its owner can no longer
      // mark it active, so what it took can be given back below; a claim the owner just finished is not
      // PENDING any more and this loses, which is right.
      if (!(await this.admissions.abandonStale(row, context.now)))
        return DeepResearchReuseBlock.LOST;
      reusing = { ...row, state: DeepResearchAdmissionState.RELEASED };
    }
    // A released attempt (abandoned here or settled earlier) may still owe its refund or its slot: give
    // both back before the id is decided again as a new attempt.
    if (reusing.state === DeepResearchAdmissionState.RELEASED) {
      await this.applySideEffect(reusing, DeepResearchSettlement.RELEASE, context.now);
    }
    if (!(await this.admissions.takeOver(reusing, fresh))) return DeepResearchReuseBlock.LOST;
    return this.owned(input, quoted ? row.priceMicroUsd : null);
  }

  /** The claim timing, all registry settings (auth.deepResearchClaim*). */
  private claimTiming(): { staleMs: number; waitMs: number; pollMs: number } {
    const { settings } = authSettingsRegistry;
    return {
      staleMs:
        this.tunables.get(settings.deepResearchClaimStaleSeconds) * DEEP_RESEARCH_MS_PER_SECOND,
      waitMs:
        this.tunables.get(settings.deepResearchClaimWaitSeconds) * DEEP_RESEARCH_MS_PER_SECOND,
      pollMs: this.tunables.get(settings.deepResearchClaimPollMs),
    };
  }

  private isStale(row: DeepResearchAdmissionRow, now: Date): boolean {
    return now.getTime() - row.claimedAt.getTime() > this.claimTiming().staleMs;
  }

  private static freshClaim(
    context: DeepResearchContext,
    facts: DeepResearchPlanFacts | null,
  ): {
    billing: DeepResearchAdmissionBilling;
    periodKey: string;
    size: DeepResearchJobSize;
    priceMicroUsd: bigint;
    pricePolicyVersion: number | null;
    now: Date;
  } {
    // Said from the first insert: a crash or a quote must not leave a row an older image would read as its own.
    const billing =
      context.pricePolicyVersion === null
        ? DeepResearchAdmissionBilling.INCLUDED
        : DeepResearchAdmissionBilling.WALLET;
    return {
      billing: context.subject.isAdmin ? DeepResearchAdmissionBilling.EXEMPT : billing,
      pricePolicyVersion: context.pricePolicyVersion,
      periodKey: context.monthKey,
      size: facts?.size ?? DeepResearchJobSize.LARGE,
      priceMicroUsd: context.priceMicroUsd,
      now: context.now,
    };
  }

  private async owned(
    input: { userId: string; requestId: string },
    quotedMicroUsd: bigint | null,
  ): Promise<DeepResearchClaim> {
    const row = await this.admissions.find(input.userId, input.requestId);
    if (row === null) throw this.inProgress();
    return { kind: 'owned', row, quotedMicroUsd };
  }

  /** A second caller with the same id lets the first decide; it never decides in parallel. */
  private async waitForDecision(row: DeepResearchAdmissionRow, deadline: number): Promise<void> {
    const { pollMs } = this.claimTiming();
    while (Date.now() < deadline) {
      await sleep(pollMs);
      const current = await this.admissions.find(row.userId, row.requestId);
      if (current?.state !== DeepResearchAdmissionState.PENDING) return;
    }
    throw this.inProgress();
  }

  // ── settlement ────────────────────────────────────────────────────────────

  /**
   * Gives back what a RELEASED attempt took, or commits the slot on CONSUME. A row that never saved its
   * ids (a claim abandoned after a crash) is undone by its derived keys, BOTH the slot and the dollar,
   * whatever its billing says: a crash after the charge leaves billing INCLUDED, and the money is still owed.
   */
  private async applySideEffect(
    row: DeepResearchAdmissionRow,
    settlement: DeepResearchSettlement,
    now: Date,
    spentMicroUsd?: number,
  ): Promise<DeepResearchSideEffect> {
    const releasing = settlement === DeepResearchSettlement.RELEASE;
    if (row.billing === DeepResearchAdmissionBilling.EXEMPT) return NO_EFFECT;
    if (!releasing && typeof row.budgetMicroUsd === 'bigint') {
      return this.settleBudget(row, row.budgetMicroUsd, now, spentMicroUsd);
    }
    return this.settleCountOrCharge(row, releasing, now);
  }

  /** PAID and WALLET both took the user's money, so a release owes it back. */
  private static tookMoney(row: DeepResearchAdmissionRow): boolean {
    return (
      row.billing === DeepResearchAdmissionBilling.PAID ||
      row.billing === DeepResearchAdmissionBilling.WALLET
    );
  }

  /** The slot or the flat charge of a job that is not a bought budget. */
  private async settleCountOrCharge(
    row: DeepResearchAdmissionRow,
    releasing: boolean,
    now: Date,
  ): Promise<DeepResearchSideEffect> {
    const abandoned = row.featureUsageId === null && row.creditRequestId === null;
    if (row.billing === DeepResearchAdmissionBilling.INCLUDED || (abandoned && releasing)) {
      await this.settleSlot(row, releasing);
    }
    const owesRefund = releasing && (DeepResearchAllowanceService.tookMoney(row) || abandoned);
    return owesRefund ? this.refundCharge(row, now) : NO_EFFECT;
  }

  /**
   * A bought budget at the end of a job that delivered: keep what the job used plus the margin frozen at purchase
   * (never above the budget and its top-ups) and return the rest of all its charges in one batch. Once: the kept
   * part was stored when the job ended, so a repeat cannot name another one; the refunded amount is saved (0 when
   * nothing is returned); and a CONSUME that carries no spend keeps everything (an older research-service never
   * over-refunds). While a top-up is undecided nothing moves and the job stays owed.
   */
  private async settleBudget(
    row: DeepResearchAdmissionRow,
    budget: bigint,
    now: Date,
    spentMicroUsd: number | undefined,
  ): Promise<DeepResearchSideEffect> {
    if (row.refundedMicroUsd !== null) {
      return { refundedMicroUsd: row.refundedMicroUsd, refundPending: false };
    }
    const charges = await this.chargesOf(row, now);
    if (charges.undecided) {
      this.logger.warn(
        `settle: a top-up is still undecided or being returned request=${row.requestId}`,
      );
      return { refundedMicroUsd: 0n, refundPending: true };
    }
    const total = budget + charges.toppedUpMicroUsd;
    // No stored amount: an earlier image ended this job, so it is worked out from the spend as that image did.
    const keep = row.keepMicroUsd ?? budgetKeepOf(row, total, spentMicroUsd);
    if (keep >= total) {
      await this.admissions.recordRefund(row.id, 0n);
      return NO_EFFECT;
    }
    const refund = await this.credit.refundUnused({
      userId: row.userId,
      creditRequestIds: charges.creditRequestIds,
      batchKey: settleBatchKeyFor(row),
      since: row.createdAt,
      keepMicroUsd: keep,
    });
    if (refund.pending) {
      this.logger.warn(`settle: budget refund still pending request=${row.requestId}`);
      return { refundedMicroUsd: 0n, refundPending: true };
    }
    await this.admissions.recordRefund(row.id, refund.refundedMicroUsd);
    return { refundedMicroUsd: refund.refundedMicroUsd, refundPending: false };
  }

  /** What this attempt was paid with: the charge at its start, then every top-up that was applied. */
  private async chargesOf(row: DeepResearchAdmissionRow, now: Date): Promise<DeepResearchCharges> {
    const topUps = await this.admissions.findTopUps(row);
    const applied = topUps.filter(
      (topUp) =>
        topUp.state === DeepResearchExtensionState.APPLIED && topUp.attempt === row.attempt,
    );
    return {
      creditRequestIds: [
        row.creditRequestId ?? creditRequestIdFor(row),
        ...applied.map((topUp) => topUp.creditRequestId),
      ],
      toppedUpMicroUsd: applied.reduce((sum, topUp) => sum + topUp.addMicroUsd, 0n),
      undecided: await this.extensions.closeLeftovers(row, topUps, now),
    };
  }

  private async settleSlot(row: DeepResearchAdmissionRow, releasing: boolean): Promise<void> {
    const slotId = row.featureUsageId ?? (releasing ? await this.findSlotId(row) : null);
    if (slotId === null) return;
    await (releasing ? this.usage.release(slotId) : this.usage.consume(slotId));
  }

  /**
   * Gives back all the job paid. Each charge returns whole under its own key, so the settled ones do not wait for a
   * top-up that is still undecided: that one gives its own charge back when it finds the job over, or a repeat does.
   */
  private async refundCharge(
    row: DeepResearchAdmissionRow,
    now: Date,
  ): Promise<DeepResearchSideEffect> {
    if (row.refundedMicroUsd !== null) {
      return { refundedMicroUsd: row.refundedMicroUsd, refundPending: false };
    }
    const charges = await this.chargesOf(row, now);
    let refunded = 0n;
    let pending = charges.undecided;
    for (const creditRequestId of charges.creditRequestIds) {
      const refund = await this.credit.refund({
        userId: row.userId,
        creditRequestId,
        since: row.createdAt,
      });
      refunded += refund.refundedMicroUsd;
      pending ||= refund.pending;
    }
    if (pending) {
      // The charge's hold is still open: the credit sweeper reclaims it (15 minutes), or a repeat of
      // RELEASE refunds it once it is closed.
      this.logger.warn(`settle: refund still pending request=${row.requestId}`);
      return { refundedMicroUsd: 0n, refundPending: true };
    }
    await this.admissions.recordRefund(row.id, refunded);
    return { refundedMicroUsd: refunded, refundPending: false };
  }

  /** The slot a claim held before it could save its id (crash between the hold and the saved answer). */
  private async findSlotId(row: DeepResearchAdmissionRow): Promise<string | null> {
    const slot = await this.usage.findByRequest({
      userId: row.userId,
      feature: PlanFeatureKey.DEEP_RESEARCH,
      requestId: featureRequestIdFor(row.requestId, row.attempt),
    });
    return slot?.id ?? null;
  }

  /**
   * A RELEASE for a request nobody admitted answers "nothing held" and leaves a tombstone, so a late admit
   * with the same key is refused instead of taking a hold that no job will ever settle. Losing the insert
   * race to a real admit just means the request is known now: settle it the normal way.
   */
  private async burnUnknownRequest(
    input: { userId: string; requestId: string; settlement: DeepResearchSettlement },
    now: Date,
  ): Promise<DeepResearchSettleResult> {
    if ((await this.users.findUserById(input.userId)) === null)
      return this.nothingHeld(input.settlement);
    const placed = await this.admissions.tombstone({
      userId: input.userId,
      requestId: input.requestId,
      periodKey: utcMonthKey(now),
      now,
    });
    return placed ? this.nothingHeld(input.settlement) : this.settle(input, now);
  }

  private nothingHeld(settlement: DeepResearchSettlement): DeepResearchSettleResult {
    return {
      applied: false,
      state: null,
      settlement,
      billing: null,
      refundedMicroUsd: 0,
      refundPending: false,
    };
  }

  /** A burned key, a quote, or a claim still deciding: nothing was admitted. */
  private static isUndecided(row: DeepResearchAdmissionRow): boolean {
    return (
      row.tombstone ||
      row.state === DeepResearchAdmissionState.QUOTED ||
      row.state === DeepResearchAdmissionState.PENDING
    );
  }

  /** A request with no saved answer yet: unknown, only quoted, or still being decided (or died deciding). */
  private async settleUndecided(
    row: DeepResearchAdmissionRow | null,
    input: { userId: string; requestId: string; settlement: DeepResearchSettlement },
    now: Date,
  ): Promise<DeepResearchSettleResult> {
    const releasing = input.settlement === DeepResearchSettlement.RELEASE;
    if (row?.tombstone === true) {
      if (releasing) return this.nothingHeld(input.settlement);
      throw this.requestUnknown();
    }
    if (row === null) {
      // Giving back what was never held is already true; only a CONSUME of nothing is a caller bug.
      if (releasing) return this.burnUnknownRequest(input, now);
      throw this.requestUnknown();
    }
    if (!releasing) throw this.notAdmitted();
    // A quote held nothing, so giving it back is already true; a claim still deciding answers 409
    // until it is stale, then it is taken over and whatever it held is given back.
    return row.state === DeepResearchAdmissionState.QUOTED
      ? this.settleResult(row, input.settlement, false, NO_EFFECT)
      : this.releaseStalePending(row, now);
  }

  /**
   * A crash between the hold or the charge and the saved answer leaves a PENDING row. Once its claim is
   * stale a RELEASE takes it over and gives back whatever was held or charged: the slot (looked up by its
   * request key) and the dollar (looked up by its credit request id). Both are no-ops if nothing happened.
   * A younger claim may still be deciding: 409, try again.
   */
  private async releaseStalePending(
    row: DeepResearchAdmissionRow,
    now: Date,
  ): Promise<DeepResearchSettleResult> {
    if (!this.isStale(row, now)) throw this.inProgress();
    if (!(await this.admissions.abandonStale(row, now))) {
      return this.settleResult(
        await this.reread(row),
        DeepResearchSettlement.RELEASE,
        false,
        NO_EFFECT,
      );
    }
    const released = { ...row, state: DeepResearchAdmissionState.RELEASED };
    const effect = await this.applySideEffect(released, DeepResearchSettlement.RELEASE, now);
    return this.settleResult(released, DeepResearchSettlement.RELEASE, true, effect);
  }

  private settleResult(
    row: DeepResearchAdmissionRow,
    settlement: DeepResearchSettlement,
    applied: boolean,
    effect: DeepResearchSideEffect,
  ): DeepResearchSettleResult {
    return {
      applied,
      state: row.state,
      settlement,
      billing: row.billing,
      refundedMicroUsd: Number(row.refundedMicroUsd ?? effect.refundedMicroUsd),
      refundPending: effect.refundPending,
    };
  }

  private async reread(row: DeepResearchAdmissionRow): Promise<DeepResearchAdmissionRow> {
    return (await this.admissions.find(row.userId, row.requestId)) ?? row;
  }

  // ── facts ─────────────────────────────────────────────────────────────────

  private async resolveContext(
    userId: string,
    now: Date,
    callerPolicyVersion?: number,
  ): Promise<DeepResearchContext> {
    const person = await this.subjects.find(userId, now);
    if (person === null) throw new EntityNotFoundException('User', userId);
    return {
      ...person,
      // The plan's own price when it has one, else the one global setting. A trial gets Free's, like its count.
      priceMicroUsd:
        person.facts?.priceMicroUsd ??
        BigInt(this.tunables.get(authSettingsRegistry.settings.deepResearchOveragePriceMicroUsd)),
      budget: this.budgetSettings(),
      monthKey: utcMonthKey(now),
      now,
      callerPolicyVersion,
      pricePolicyVersion: this.policies.versionForNewJob(callerPolicyVersion),
    };
  }

  /** The bought-budget range and margin, all registry settings (auth.deepResearchBudget*). */
  private budgetSettings(): DeepResearchContext['budget'] {
    const { settings } = authSettingsRegistry;
    return {
      minMicroUsd: this.tunables.get(settings.deepResearchBudgetMinMicroUsd),
      maxMicroUsd: this.tunables.get(settings.deepResearchBudgetMaxMicroUsd),
      marginBps: this.tunables.get(settings.deepResearchBudgetMarginBps),
    };
  }

  private async includedUsed(userId: string, monthKey: string): Promise<number> {
    return this.usage.countWhere({
      userId,
      feature: PlanFeatureKey.DEEP_RESEARCH,
      periodKey: monthKey,
    });
  }

  /** The wallet as a read: it moves nothing and takes no hold. */
  private async peekMoney(userId: string, priceMicroUsd: bigint): Promise<DeepResearchMoney> {
    const balances = await this.wallets.getBalances(userId);
    return {
      priceMicroUsd,
      creditAvailableMicroUsd: balances.availableMicroUsd > 0n ? balances.availableMicroUsd : 0n,
    };
  }

  private inProgress(): BusinessException {
    return new BusinessException(
      'The same Deep research request is being decided; try again',
      'DEEP_RESEARCH_ADMISSION_IN_PROGRESS',
      HttpStatus.CONFLICT,
    );
  }

  /** Our own code in the body, so the research side can tell an unknown request from a missing route. */
  private requestUnknown(): BusinessException {
    return new BusinessException(
      'No such Deep research request',
      'DEEP_RESEARCH_REQUEST_UNKNOWN',
      HttpStatus.NOT_FOUND,
    );
  }

  /** A RELEASE for this key arrived first: the key is burned and cannot start a job. */
  private requestReleased(): BusinessException {
    return new BusinessException(
      'This Deep research request was released before it was admitted',
      'DEEP_RESEARCH_REQUEST_RELEASED',
      HttpStatus.CONFLICT,
    );
  }

  private notAdmitted(): BusinessException {
    return new BusinessException(
      'This Deep research request has not been admitted',
      'DEEP_RESEARCH_NOT_ADMITTED',
      HttpStatus.CONFLICT,
    );
  }
}
