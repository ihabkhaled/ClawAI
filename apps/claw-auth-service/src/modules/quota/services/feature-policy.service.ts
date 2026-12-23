import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  FILE_ALLOWANCE_FEATURES,
  FILE_FAILURE_WINDOW,
  FILE_FAILURE_WINDOW_MS,
  FILE_HOLD_MS_PER_SECOND,
} from '../constants/file-quota.constants';
import { fileQuotaSettingDefinitions } from '../settings/file-quota.settings';
import { defaultFileRule } from '../utilities/file-quota.utility';
import {
  FeatureUsageState,
  PlanFeatureAccessMode,
  PlanFeatureKey,
  PlanFeatureWindow,
} from '../../../generated/prisma';
import {
  OPEN_RESEARCH_ALLOWANCE_RULE,
  RESEARCH_ALLOWANCE_FEATURES,
} from '../../plans/constants/research-allowance.constants';
import { PlanBillingRepository } from '../../plans/repositories/plan-billing.repository';
import { type FeatureRuleValues } from '../../plans/types/feature-rule-values.types';
import { FeatureUsageRepository } from '../repositories/feature-usage.repository';
import { featurePeriodKey } from '../utilities/feature-window.utility';
import {
  type FeatureAllowanceSnapshot,
  type FeatureReservationResult,
  type FeatureReserveInput,
  type HeldFeature,
  type HoldLease,
  type HoldLeaseAnswer,
  type HoldSettlement,
  type ObservedFeatureSnapshotInput,
  type ObservedFeatureUsageInput,
} from '../types/quota.types';

// Feature allowances are enforced here, on the server, against a durable
// ledger. A cleared browser, a second device or a replayed request must never
// hand a Free user a second lifetime trial.
//
// The reserve → consume/release cycle exists so a failed run is not charged:
// the trial is held before execution and only spent once the user actually
// received a result.
@Injectable()
export class FeaturePolicyService {
  private readonly logger = new Logger(FeaturePolicyService.name);

  constructor(
    private readonly planBilling: PlanBillingRepository,
    private readonly usage: FeatureUsageRepository,
    private readonly tunables: CachedSettingsReader,
  ) {}

  async evaluate(params: {
    userId: string;
    planId: string | null;
    feature: PlanFeatureKey;
    billingPeriodKey: string | null;
  }): Promise<FeatureAllowanceSnapshot> {
    this.logger.debug(`evaluate: user=${params.userId} feature=${params.feature}`);
    const rule = await this.ruleFor(params.planId, params.feature);
    // No plan or no rule is an incomplete policy, and an incomplete policy
    // fails CLOSED rather than granting the feature (`ruleFor` has the one exception).
    if (!rule || rule.accessMode === PlanFeatureAccessMode.DISABLED) {
      return this.deniedSnapshot(params.feature);
    }
    if (rule.accessMode === PlanFeatureAccessMode.ENABLED) {
      const periodKey = featurePeriodKey(rule.window, new Date(), params.billingPeriodKey);
      const used = await this.usage.countActive({
        userId: params.userId,
        feature: params.feature,
        periodKey,
      });
      return {
        feature: params.feature,
        allowed: true,
        limit: null,
        used,
        remaining: null,
        window: null,
      };
    }
    return this.limitedSnapshot(params, rule);
  }

  /**
   * A crash between reserve and settle would hold a file slot for the rest of the day. A hold older than
   * the stale setting is freed before the next one is counted.
   */
  private async releaseAbandonedFileHolds(userId: string, feature: PlanFeatureKey): Promise<void> {
    if (!FILE_ALLOWANCE_FEATURES.includes(feature)) return;
    const staleSeconds = this.tunables.get(fileQuotaSettingDefinitions.fileReservationStaleSeconds);
    const released = await this.usage.releaseReservedBefore({
      userId,
      feature,
      reservedBefore: new Date(Date.now() - staleSeconds * FILE_HOLD_MS_PER_SECOND),
    });
    if (released > 0) {
      this.logger.warn(
        `reserve: freed stale holds user=${userId} feature=${feature} n=${released}`,
      );
    }
  }

  /**
   * A failed file costs no daily slot, so the daily count alone would let one user repeat a failing file all
   * day. Checked here because every service that makes files reserves here. A repeat of a run that is working
   * or delivered is not a new job and passes.
   */
  private async tooManyFileFailures(params: {
    userId: string;
    feature: PlanFeatureKey;
    requestId: string;
  }): Promise<Extract<FeatureReservationResult, { ok: false }> | null> {
    const { userId, feature, requestId } = params;
    if (!FILE_ALLOWANCE_FEATURES.includes(feature)) return null;
    const limit = this.tunables.get(fileQuotaSettingDefinitions.fileFailuresPerHour);
    const used = await this.usage.countReleasedSince({
      userId,
      features: FILE_ALLOWANCE_FEATURES,
      since: new Date(Date.now() - FILE_FAILURE_WINDOW_MS),
    });
    if (used < limit) return null;
    const run = await this.usage.findByRequest({ userId, feature, requestId });
    if (run !== null && run.state !== FeatureUsageState.RELEASED) return null;
    this.logger.warn(`reserve: too many failed files user=${userId} failed=${used} limit=${limit}`);
    return {
      ok: false,
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used,
      limit,
      window: FILE_FAILURE_WINDOW,
    };
  }

  /**
   * The plan's rule. A plan with no rule for web search or web fetch counts them
   * uncapped: it could always do both, and only a configured rule may refuse. A plan
   * with no rule for file work gets the registry's daily default.
   */
  private async ruleFor(
    planId: string | null,
    feature: PlanFeatureKey,
  ): Promise<FeatureRuleValues | null> {
    if (!planId) return null;
    const rule = await this.planBilling.findFeatureRule(planId, feature);
    if (rule) return rule;
    if (RESEARCH_ALLOWANCE_FEATURES.includes(feature)) return OPEN_RESEARCH_ALLOWANCE_RULE;
    return defaultFileRule(this.tunables, feature);
  }

  private deniedSnapshot(feature: PlanFeatureKey): FeatureAllowanceSnapshot {
    return { feature, allowed: false, limit: null, used: 0, remaining: null, window: null };
  }

  private async limitedSnapshot(
    params: { userId: string; feature: PlanFeatureKey; billingPeriodKey: string | null },
    rule: FeatureRuleValues,
  ): Promise<FeatureAllowanceSnapshot> {
    const limit = rule.limit ?? 0;
    const periodKey = featurePeriodKey(rule.window, new Date(), params.billingPeriodKey);
    const used = await this.usage.countActive({
      userId: params.userId,
      feature: params.feature,
      periodKey,
    });
    return {
      feature: params.feature,
      allowed: used < limit,
      limit,
      used,
      remaining: Math.max(0, limit - used),
      window: rule.window,
    };
  }

  /** Until when a run is taken to be alive if it does not renew. File work only. */
  private leaseOf(feature: PlanFeatureKey, owner: string | undefined): HoldLease | undefined {
    if (owner === undefined || !FILE_ALLOWANCE_FEATURES.includes(feature)) return undefined;
    const seconds = this.tunables.get(fileQuotaSettingDefinitions.fileReservationLeaseSeconds);
    return { owner, expiresAt: new Date(Date.now() + seconds * FILE_HOLD_MS_PER_SECOND) };
  }

  /** False once the hold was settled or another run took it over. */
  async renewLease(reservationId: string, leaseOwner: string): Promise<boolean> {
    const lease = this.leaseOf(PlanFeatureKey.FILE_TRANSFORM, leaseOwner);
    const renewed = lease !== undefined && (await this.usage.renewLease(reservationId, lease));
    this.logger.debug(`renewLease: reservation=${reservationId} renewed=${String(renewed)}`);
    return renewed;
  }

  // Holds one run of the allowance. Idempotent per requestId, so a retry of the
  // same request reuses its reservation instead of consuming a second run.
  async reserve({ leaseOwner, ...params }: FeatureReserveInput): Promise<FeatureReservationResult> {
    const rule = await this.ruleFor(params.planId, params.feature);
    if (!rule || rule.accessMode === PlanFeatureAccessMode.DISABLED) {
      this.logger.warn(`reserve: denied user=${params.userId} feature=${params.feature}`);
      return { ok: false, reason: 'FEATURE_DISABLED', used: 0, limit: 0 };
    }
    await this.releaseAbandonedFileHolds(params.userId, params.feature);
    const failures = await this.tooManyFileFailures(params);
    if (failures !== null) {
      return failures;
    }
    const periodKey = featurePeriodKey(rule.window, new Date(), params.billingPeriodKey);
    const limit = rule.accessMode === PlanFeatureAccessMode.LIMITED ? (rule.limit ?? 0) : null;
    // The count and the write are one atomic step in the repository, so concurrent
    // reserves cannot overshoot the cap.
    const lease = this.leaseOf(params.feature, leaseOwner);
    const outcome = await this.usage.reserveWithinLimit({
      ...params,
      window: rule.window,
      periodKey,
      limit,
      ...(lease === undefined ? {} : { lease }),
    });
    if (!outcome.held) {
      this.logger.warn(
        `reserve: exhausted user=${params.userId} feature=${params.feature} used=${outcome.used} limit=${limit}`,
      );
      return {
        ok: false,
        reason: 'FEATURE_TRIAL_EXHAUSTED',
        used: outcome.used,
        limit: limit ?? 0,
      };
    }
    this.logger.log(`reserve: held user=${params.userId} feature=${params.feature}`);
    const held = {
      ok: true,
      reservationId: outcome.record.id,
      existing: outcome.existing,
    } as const;
    return lease === undefined
      ? held
      : { ...held, ...this.leaseAnswer(outcome.record.leaseExpiresAt, outcome) };
  }

  /** Tells a repeated request whether the run that holds the slot is still alive, and for how long. */
  private leaseAnswer(
    expiresAt: Date | null,
    { takenOver }: Pick<HeldFeature, 'takenOver'>,
  ): HoldLeaseAnswer {
    const left = expiresAt === null ? null : expiresAt.getTime() - Date.now();
    return {
      ...(takenOver === true ? { takenOver } : {}),
      leaseSeconds: left === null ? null : Math.max(0, Math.ceil(left / FILE_HOLD_MS_PER_SECOND)),
    };
  }

  /** False when the hold was already settled, so nothing was counted. */
  async consume(reservationId: string, settlement: HoldSettlement = {}): Promise<boolean> {
    const settled = await this.usage.consume(reservationId, settlement);
    this.logger.debug(`consume: reservation=${reservationId} settled=${String(settled)}`);
    return settled;
  }

  /** False when the hold was already settled, so nothing was given back. */
  async release(reservationId: string, settlement: HoldSettlement = {}): Promise<boolean> {
    const settled = await this.usage.release(reservationId, settlement);
    this.logger.debug(
      `release: reservation=${reservationId} settled=${String(settled)} reason=${settlement.reason ?? 'failed'}`,
    );
    return settled;
  }

  async observe(params: ObservedFeatureUsageInput): Promise<void> {
    this.logger.debug(`observe: user=${params.userId} feature=${params.feature}`);
    const record = await this.usage.reserve({
      ...params,
      planId: null,
      window: PlanFeatureWindow.LIFETIME,
      periodKey: 'LIFETIME',
    });
    await this.usage.consume(record.id);
    this.logger.log(`observe: recorded user=${params.userId} feature=${params.feature}`);
  }

  async evaluateObserved(params: ObservedFeatureSnapshotInput): Promise<FeatureAllowanceSnapshot> {
    this.logger.debug(`evaluateObserved: user=${params.userId} feature=${params.feature}`);
    const used = await this.usage.countActive({
      ...params,
      periodKey: 'LIFETIME',
    });
    return {
      feature: params.feature,
      allowed: true,
      limit: null,
      used,
      remaining: null,
      window: null,
    };
  }
}
