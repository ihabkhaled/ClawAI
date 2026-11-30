import { Injectable, Logger } from '@nestjs/common';

import { utcMonthKey } from '../../../common/utilities/period-key.utility';
import { PlanFeatureKey, PlanFeatureWindow } from '../../../generated/prisma';
import { PlansRepository } from '../../plans/repositories/plans.repository';
import { FeatureUsageRepository } from '../repositories/feature-usage.repository';
import {
  type FeatureAllowanceSnapshot,
  type FeatureReservationDecision,
  type ThreadAllowanceLimits,
} from '../types/quota.types';
import { toThreadAllowanceCaps, toThreadAllowanceRow } from '../utilities/thread-allowance.utility';
import { FeaturePolicyService } from './feature-policy.service';

/**
 * The Thread allowance (ADR-242): the only plan numbers that limit Thread generation. A cap per UTC
 * month and a cap for the life of the account, both columns of the plan, counted over
 * THREAD_GENERATION runs only. The research, judge and critic plan rules play no part here.
 */
@Injectable()
export class ThreadAllowanceService {
  private readonly logger = new Logger(ThreadAllowanceService.name);

  constructor(
    private readonly plans: PlansRepository,
    private readonly usage: FeatureUsageRepository,
    private readonly policy: FeaturePolicyService,
  ) {}

  /**
   * Holds one run before a Thread job starts. `planId: null` is an unmetered caller
   * (administrator): the run is recorded and never refused.
   */
  async reserve(input: {
    userId: string;
    planId: string | null;
    requestId: string;
  }): Promise<FeatureReservationDecision> {
    const feature = PlanFeatureKey.THREAD_GENERATION;
    if (input.planId === null) {
      await this.policy.observe({ userId: input.userId, feature, requestId: input.requestId });
      return { allowed: true, reservationId: null };
    }
    const plan = await this.plans.findById(input.planId);
    const off = this.switchedOff(plan);
    if (off !== null) return off;
    const limits = plan as ThreadAllowanceLimits;
    const monthKey = utcMonthKey(new Date());
    const outcome = await this.usage.reserveWithinCaps(
      {
        userId: input.userId,
        planId: input.planId,
        feature,
        // A run made under a lifetime cap is marked, so only such runs count against one.
        window:
          limits.maxThreadGenerationsLifetime === null
            ? PlanFeatureWindow.MONTH
            : PlanFeatureWindow.LIFETIME,
        periodKey: monthKey,
        requestId: input.requestId,
      },
      toThreadAllowanceCaps(limits, monthKey),
    );
    if (outcome.held) return { allowed: true, reservationId: outcome.record.id };
    this.logger.warn(
      `reserve: exhausted user=${input.userId} feature=${feature} window=${outcome.cap.window} used=${String(outcome.used)} limit=${String(outcome.cap.limit)}`,
    );
    return {
      allowed: false,
      reason: 'FEATURE_TRIAL_EXHAUSTED',
      used: outcome.used,
      limit: outcome.cap.limit,
      window: outcome.cap.window,
    };
  }

  /** The usage page row: the cap that leaves the least. Read-only. */
  async snapshot(userId: string, limits: ThreadAllowanceLimits): Promise<FeatureAllowanceSnapshot> {
    const caps = toThreadAllowanceCaps(limits, utcMonthKey(new Date()));
    const feature = PlanFeatureKey.THREAD_GENERATION;
    const counted = await Promise.all(
      caps.map(async (cap) => ({
        cap,
        used: await this.usage.countWhere({ userId, feature, ...cap.where }),
      })),
    );
    const monthUsed =
      counted.length === 0
        ? await this.usage.countWhere({ userId, feature, periodKey: utcMonthKey(new Date()) })
        : 0;
    return toThreadAllowanceRow(counted, monthUsed);
  }

  /** A missing plan fails closed; a 0 cap means the plan includes no Thread generation. */
  private switchedOff(plan: ThreadAllowanceLimits | null): FeatureReservationDecision | null {
    const lifetimeOff = plan?.maxThreadGenerationsLifetime === 0;
    if (plan !== null && !lifetimeOff && plan.maxThreadGenerationsPerMonth !== 0) return null;
    return {
      allowed: false,
      reason: 'FEATURE_DISABLED',
      used: 0,
      limit: 0,
      window: lifetimeOff ? PlanFeatureWindow.LIFETIME : PlanFeatureWindow.MONTH,
    };
  }
}
