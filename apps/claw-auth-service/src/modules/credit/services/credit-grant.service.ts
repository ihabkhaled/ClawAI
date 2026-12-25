import { Injectable, Logger } from '@nestjs/common';

import { BillingIntervalKind, type UserCreditWallet } from '../../../generated/prisma';
import { PlanBillingRepository } from '../../plans/repositories/plan-billing.repository';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import { type PaidWindow } from '../../plans/types/paid-period.types';
import { paidMonthAllowance } from '../../plans/utilities/paid-period.utility';
import { CreditWalletRepository } from '../repositories/credit-wallet.repository';
import { CreditEventService } from './credit-event.service';
import { CreditWalletService } from './credit-wallet.service';
import {
  type CreditBalances,
  type PaidPeriodGrant,
  type PlanPeriodGrant,
} from '../types/credit.types';
import { availableMicroUsd } from '../utilities/credit-bucket.utility';
import { planCreditTerms } from '../../plans/utilities/plan-credit-terms.utility';
import { creditFromPayment } from '../utilities/credit-conversion.utility';
import {
  currentGrantPeriodKey,
  nextGrantResetAt,
  paidGrantStamp,
} from '../utilities/credit-period.utility';
import {
  CREDIT_GRANT_RENEWAL_BATCH_SIZE,
  CREDIT_GRANT_ROLL_TRIES,
} from '../constants/credit.constants';

/**
 * A paid plan's month runs from the payment (REQ-PLAN-CREDIT-003); everything else is the calendar month.
 * In a paid month the wallet holds the allowance less what the ledger shows was used of that month, so however
 * often the plan changes or is restored inside it, one paid month never gives the credit twice.
 *
 * Owns the perishable half of the wallet: what a plan grants each period, and
 * what happens to whatever is left when the period ends.
 *
 * The allowance is a SHARE OF WHAT THE USER PAYS:
 * `monthlyBaseMinor × creditPercentBps / 10000`, both frozen on the price version the user is on
 * (ADR-078, amended). Pay $20 on a 30% plan and $6 becomes connector credit.
 *
 * Derived, never stored. An absolute per-plan credit column would be a second
 * number tracking the price, and the two drift the first time somebody reprices
 * a plan and forgets the other column — which is exactly how a customer ends up
 * reading "$6.00 credit, $5.40 left" and being refused at $4.00 by a different
 * subsystem.
 *
 * `monthlyProviderCostCeilingMicroUsd` is NOT this number. It is the fair-use
 * bound on total weighted spend across every provider, local included, and a
 * PAYG reservation deliberately passes `null` for it so a user who bought
 * credit can actually spend it.
 *
 * Unused grant does NOT roll over. The sweep is written as its own
 * GRANT_EXPIRY ledger row rather than a silent overwrite, so the balance still
 * sums to the ledger across a period boundary.
 */
@Injectable()
export class CreditGrantService {
  private readonly logger = new Logger(CreditGrantService.name);

  constructor(
    private readonly wallets: CreditWalletService,
    private readonly walletRepository: CreditWalletRepository,
    private readonly plans: PlansRepository,
    private readonly planBilling: PlanBillingRepository,
    private readonly events: CreditEventService,
  ) {}

  /**
   * Brings one wallet up to date and returns its balances.
   *
   * Called on the reservation path, not only from the scheduler. A user who
   * signs up — or whose period rolls — one minute before their next message
   * must not be told they have no credit until a background job happens to run.
   * The scheduler remains the backstop for users who are not making requests,
   * so the balance on their billing page is right too.
   *
   * Many callers may arrive together. A roll that finds the wallet moved writes nothing; the caller reads the wallet
   * again and decides again, so it gets the winner's wallet and never a second grant.
   */
  async ensureCurrentPeriod(userId: string): Promise<CreditBalances> {
    for (let attempt = 1; attempt <= CREDIT_GRANT_ROLL_TRIES; attempt += 1) {
      const wallet = await this.wallets.ensure(userId);
      const now = new Date();
      const paid = await this.plans.findPaidWindow(userId, now);
      const current = (await this.needsRoll(wallet, paid, now))
        ? await this.roll(wallet, paid, now)
        : wallet;
      if (current !== null) {
        return CreditGrantService.toBalances(current);
      }
    }
    this.logger.warn(
      `ensureCurrentPeriod: wallet of user=${userId} kept moving, period not rolled`,
    );
    return CreditGrantService.toBalances(await this.wallets.ensure(userId));
  }

  /** A new month, a plan with credit on a zero grant, or a plan that shrank within the month. */
  private async needsRoll(
    wallet: UserCreditWallet,
    paid: PaidWindow | null,
    now: Date,
  ): Promise<boolean> {
    if (paid !== null) {
      return this.needsPaidRoll(wallet, paid);
    }
    if (CreditGrantService.isCalendarRollDue(wallet, now)) {
      return true;
    }
    return wallet.periodGrantMicroUsd === 0n
      ? (await this.resolvePeriodGrant(wallet.userId)).amountMicroUsd > 0n
      : this.isDowngraded(wallet);
  }

  /**
   * A new calendar month, or a finished paid month left behind. The stored key of a paid month is the month it
   * ends in, so a user moved to an admin grant would otherwise wait one more month for the calendar grant.
   */
  private static isCalendarRollDue(wallet: UserCreditWallet, now: Date): boolean {
    return (
      wallet.periodKey < currentGrantPeriodKey(now) ||
      (Boolean(wallet.paidPeriodStartAt) && wallet.grantResetsAt <= now)
    );
  }

  /** A later paid month than the one granted, or a plan change inside it. Never an earlier one. */
  private async needsPaidRoll(wallet: UserCreditWallet, paid: PaidWindow): Promise<boolean> {
    const granted = wallet.paidPeriodStartAt ?? null;
    // Every paid month is stamped, also at zero credit: its reset date is the money limit's too.
    if (granted === null || granted.getTime() < paid.start.getTime()) {
      return true;
    }
    if (granted.getTime() !== paid.start.getTime()) {
      return false;
    }
    const { amountMicroUsd, changedPlan } = await this.resolvePaidGrant(
      paid,
      wallet.userId,
      wallet,
    );
    return changedPlan
      ? amountMicroUsd !== wallet.periodGrantMicroUsd
      : amountMicroUsd < wallet.periodGrantMicroUsd;
  }

  /** The plan's monthly credit, or what `paidMonthAllowance` says when the subscription changed plan. */
  private async resolvePaidGrant(
    paid: PaidWindow,
    userId: string,
    granted?: UserCreditWallet,
  ): Promise<PaidPeriodGrant> {
    const grant = await this.resolvePeriodGrant(userId, granted);
    const changes = await this.plans.findPaidPlanChanges(userId, new Date());
    if (new Set(changes.map(({ plan }) => plan.id)).size < 2) {
      return { ...grant, changedPlan: false };
    }
    const steps = await Promise.all(
      changes.map(async ({ at, plan }) => {
        const onSale = await this.planBilling.findActivePrice(plan.id, BillingIntervalKind.MONTHLY);
        const terms = planCreditTerms(plan, onSale);
        const allowance = creditFromPayment(terms.monthlyBaseMinor, terms.creditPercentBps);
        return { at, allowance };
      }),
    );
    return { ...grant, amountMicroUsd: paidMonthAllowance(steps, paid), changedPlan: true };
  }

  /**
   * Did this wallet's plan shrink under it mid-period?
   *
   * A period roll was the ONLY thing that re-read the plan, so a user moved
   * from Pro back to Free kept the paid plan's grant until the month turned —
   * a free account able to spend $49.99 of connector credit on paid models.
   *
   * Deliberately one-directional on the calendar month (a paid month has `paidMonthAllowance` instead). An UPGRADE
   * is left to the period boundary:
   * rolling on a larger grant would expire what the user has and hand them a
   * fresh full allowance, so flipping plans twice in a month would mint credit.
   * Shrinking can only ever take money back, never create it.
   *
   * A rate an admin edits on the SAME plan is not a downgrade: it applies from the next grant.
   */
  private async isDowngraded(wallet: UserCreditWallet): Promise<boolean> {
    const current = await this.resolvePeriodGrant(wallet.userId, wallet);
    return current.amountMicroUsd < wallet.periodGrantMicroUsd;
  }

  /**
   * The scheduled backstop. Bounded per tick; whatever is left is picked up on
   * the next one: a wallet whose period already matches is not selected, and
   * one a request rolls at the same moment is rolled by only one of the two.
   */
  async renewStalePeriods(): Promise<number> {
    const now = new Date();
    const periodKey = currentGrantPeriodKey(now);
    const stale = await this.walletRepository.findStalePeriodWallets(
      periodKey,
      CREDIT_GRANT_RENEWAL_BATCH_SIZE,
      now,
    );
    this.logger.log(`renewStalePeriods: period=${periodKey} candidates=${String(stale.length)}`);
    let renewed = 0;
    for (const wallet of stale) {
      renewed += (await this.renewOne(wallet, now)) ? 1 : 0;
    }
    return renewed;
  }

  /** `false`: nothing was due (grace days), or a request rolled or moved the wallet first. */
  private async renewOne(wallet: UserCreditWallet, now: Date): Promise<boolean> {
    const paid = await this.plans.findPaidWindow(wallet.userId, now);
    if (!(await this.needsRoll(wallet, paid, now))) {
      await this.walletRepository.touch(wallet.id);
      return false;
    }
    return (await this.roll(wallet, paid, now)) !== null;
  }

  /**
   * What this user's plan grants per period, in integer micro-USD.
   *
   * `monthlyPrice × bps / 10000`, read from the ACTIVE immutable price version
   * so a repricing carries the grant with it and nobody has to remember a second
   * column.
   *
   * The monthly price is the basis even for a yearly subscriber. Their yearly
   * rate is the monthly one less the plan's yearly discount, so this grants them the same
   * credit per month as a monthly subscriber on the same plan rather than
   * penalising them for paying up front — a discount on the subscription is not
   * meant to be a discount on the allowance.
   *
   * A plan with no active monthly price, or a price of zero, grants nothing:
   * thirty percent of nothing is nothing. Logged with the slug, because the fix
   * is an operator publishing a price, not code inventing one.
   *
   * `granted` is this period's grant: on the same plan it keeps the rate it was made at.
   */
  async resolvePeriodGrant(userId: string, granted?: UserCreditWallet): Promise<PlanPeriodGrant> {
    const plan =
      (await this.plans.findEffectiveForUser(userId, new Date())) ??
      (await this.plans.findDefault());
    if (plan === null) {
      this.logger.warn(`resolvePeriodGrant: no plan resolved for user=${userId}`);
      return { amountMicroUsd: 0n, planId: null, percentBps: null, priceVersionId: null };
    }
    const terms = planCreditTerms(
      plan,
      await this.planBilling.findActivePrice(plan.id, BillingIntervalKind.MONTHLY),
    );
    const sameGrant =
      granted?.periodGrantPlanId === plan.id &&
      (granted.periodGrantPriceVersionId ?? null) === terms.pinnedPriceVersionId;
    const percentBps = sameGrant
      ? (granted.periodGrantPercentBps ?? terms.creditPercentBps)
      : terms.creditPercentBps;
    if (terms.monthlyBaseMinor <= 0) {
      this.logger.log(
        `resolvePeriodGrant: plan ${plan.slug} has no priced monthly version — no PAYG grant`,
      );
    }
    return {
      amountMicroUsd: creditFromPayment(terms.monthlyBaseMinor, percentBps),
      planId: plan.id,
      percentBps,
      priceVersionId: terms.pinnedPriceVersionId,
    };
  }

  /** Starts the period on the wallet that was read; `null` when it moved since, and then nothing was written. */
  private async roll(
    wallet: UserCreditWallet,
    paid: PaidWindow | null,
    now: Date,
  ): Promise<UserCreditWallet | null> {
    const stamp =
      paid === null
        ? { periodKey: currentGrantPeriodKey(now), grantResetsAt: nextGrantResetAt(now) }
        : paidGrantStamp(paid.end, now);
    const grant =
      paid === null
        ? await this.resolvePeriodGrant(wallet.userId)
        : await this.resolvePaidGrant(paid, wallet.userId);
    const left = await this.leftOfPeriod(wallet, paid, stamp.periodKey, grant.amountMicroUsd);
    this.logger.log(`roll: user=${wallet.userId} period=${stamp.periodKey}`);
    const rolled = await this.wallets.applyPeriodRoll({
      userId: wallet.userId,
      walletId: wallet.id,
      expiringMicroUsd: wallet.grantMicroUsd,
      newGrantMicroUsd: left,
      periodGrantMicroUsd: grant.amountMicroUsd,
      periodGrantPriceVersionId: grant.priceVersionId,
      periodGrantPlanId: grant.planId,
      periodGrantPercentBps: grant.percentBps,
      ...stamp,
      paidPeriodStartAt: paid?.start ?? null,
      gate: async (tx) => this.walletRepository.lockForPeriodRoll(tx, wallet),
    });
    if (rolled === null) {
      return null;
    }
    // Fire-and-forget, and deliberately AFTER the transaction: an event that
    // announced a grant the database had not committed would be a lie the
    // audit trail could not support.
    void this.events.publishGrantRenewed(wallet.userId, stamp.periodKey, grant.amountMicroUsd);
    return rolled;
  }

  /**
   * The allowance less what was already used of the same month. A plan that shrinks, or comes back, inside a
   * month does not start it again: what was spent stays spent. A new paid month starts full, except for what
   * a refunded payment already used of it.
   */
  private async leftOfPeriod(
    wallet: UserCreditWallet,
    paid: PaidWindow | null,
    periodKey: string,
    allowance: bigint,
  ): Promise<bigint> {
    const granted = !CreditGrantService.isUngranted(wallet);
    const samePeriod =
      granted &&
      (paid === null
        ? wallet.periodKey >= periodKey
        : wallet.paidPeriodStartAt?.getTime() === paid.start.getTime());
    let spent = 0n;
    if (paid !== null) {
      spent = await this.walletRepository.sumGrantSpentSince(wallet.userId, paid.countFrom);
    } else if (samePeriod) {
      // A zero grant left nothing on the wallet to count from: the ledger has what the month already used.
      spent =
        wallet.periodGrantMicroUsd === 0n
          ? await this.walletRepository.sumGrantSpentSince(
              wallet.userId,
              new Date(`${periodKey}-01T00:00:00.000Z`),
            )
          : wallet.periodGrantMicroUsd - wallet.grantMicroUsd;
    }
    const unspent = allowance - (spent > 0n ? spent : 0n);
    const floor = samePeriod ? CreditGrantService.heldFromGrant(wallet) : 0n;
    return unspent > floor ? unspent : floor;
  }

  /**
   * What open holds took from the grant (holds use the grant first). It stays in the wallet when a plan shrinks:
   * the call settles against it, and without it the balance goes below zero and eats bought credit and next month's.
   */
  private static heldFromGrant(wallet: UserCreditWallet): bigint {
    const held =
      wallet.reservedMicroUsd < wallet.grantMicroUsd
        ? wallet.reservedMicroUsd
        : wallet.grantMicroUsd;
    return held > 0n ? held : 0n;
  }

  /**
   * A wallet that has never been granted anything.
   *
   * Distinguished from "granted and fully spent" by `lifetimeGrantedMicroUsd`,
   * which is monotonic — using the current balance would re-grant every time a
   * user hit zero, which is an unlimited plan by accident.
   */
  private static isUngranted(wallet: UserCreditWallet): boolean {
    return wallet.lifetimeGrantedMicroUsd === 0n && wallet.periodGrantMicroUsd === 0n;
  }

  private static toBalances(wallet: UserCreditWallet): CreditBalances {
    return {
      wallet,
      availableMicroUsd: availableMicroUsd(
        wallet.grantMicroUsd,
        wallet.purchasedMicroUsd,
        wallet.reservedMicroUsd,
      ),
    };
  }
}
