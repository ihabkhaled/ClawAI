import { Injectable, Logger } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  VENDOR_SPEND_DAY_TTL_SECONDS,
  VENDOR_SPEND_JOB_TTL_SECONDS,
  VENDOR_SPEND_KEY_PREFIX,
} from '../constants/vendor-read.constants';
import { VendorPlatform } from '../enums/platform-read-kind.enum';
import {
  type VendorReservation,
  VendorSkipReason,
  type VendorSpendCounter,
} from '../types/vendor-read.types';
import { VendorReadSettingsService } from './vendor-read-settings.service';

/**
 * The money caps of paid vendor reads, per job and per UTC day, with Facebook's own pair on top (ADR-309 item 5).
 * Every counter lives in Redis and is moved with one atomic add, shared by every replica, so concurrent jobs can
 * never together pass a cap: a call first HOLDS the most it may cost, and is refused (the held amount handed back)
 * when any counter would pass its cap. The hold is settled to the vendor's reported charge afterwards.
 * A counter that cannot be read or written means no vendor call: a money cap fails closed.
 */
@Injectable()
export class VendorSpendService {
  private readonly logger = new Logger(VendorSpendService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly settings: VendorReadSettingsService,
  ) {}

  /** A reservation, or the reason the step is skipped. A cap of 0 is a refusal. */
  async reserve(
    jobId: string,
    platform: VendorPlatform,
    microUsd: number,
  ): Promise<VendorReservation | VendorSkipReason> {
    const counters = this.countersOf(jobId, platform);
    if (microUsd <= 0 || counters.some((counter) => counter.cap <= 0 || counter.cap < microUsd)) {
      return (
        counters.find((c) => c.cap <= 0 || c.cap < microUsd)?.reason ?? VendorSkipReason.JOB_CAP
      );
    }
    const held: VendorSpendCounter[] = [];
    let refusal: VendorSkipReason | null = null;
    try {
      for (const counter of counters) {
        const total = await this.add(counter, microUsd);
        held.push(counter);
        if (total > counter.cap) {
          refusal = counter.reason;
          break;
        }
      }
    } catch (error) {
      this.logger.warn(
        `vendor spend counter unreadable (${error instanceof Error ? error.name : 'unknown'})`,
      );
      refusal = VendorSkipReason.CAP_UNREADABLE;
    }
    if (refusal !== null) {
      await this.giveBack(held, microUsd);
      return refusal;
    }
    return { jobId, platform, reservedMicroUsd: microUsd, counters };
  }

  /** Settles a hold with the charge the vendor reported (0 when nothing ran). Never throws. */
  async settle(reservation: VendorReservation, actualMicroUsd: number): Promise<void> {
    const delta = Math.max(0, Math.round(actualMicroUsd)) - reservation.reservedMicroUsd;
    if (delta === 0) {
      return;
    }
    await Promise.all(
      reservation.counters.map(async (counter) => {
        try {
          await this.add(counter, delta);
        } catch {
          this.logger.warn('vendor spend counter not settled');
        }
      }),
    );
  }

  /** What one job has spent on vendor reads so far, in micro-USD; null when the counter cannot be read. */
  async jobSpent(jobId: string): Promise<number | null> {
    try {
      return await this.add(this.jobCounter(jobId, 'all', 0), 0);
    } catch {
      return null;
    }
  }

  /** What every vendor read has spent today (UTC day), in micro-USD; null when the counter cannot be read. */
  async daySpent(): Promise<number | null> {
    try {
      return await this.add(this.dayCounter('all', 0), 0);
    } catch {
      return null;
    }
  }

  private countersOf(jobId: string, platform: VendorPlatform): VendorSpendCounter[] {
    const caps = this.settings.caps();
    const counters = [
      this.jobCounter(jobId, 'all', caps.jobMicroUsd),
      this.dayCounter('all', caps.dayMicroUsd),
    ];
    if (platform === VendorPlatform.FACEBOOK) {
      counters.push(
        this.jobCounter(jobId, 'facebook', caps.facebookJobMicroUsd),
        this.dayCounter('facebook', caps.facebookDayMicroUsd),
      );
    }
    return counters;
  }

  private jobCounter(jobId: string, scope: string, cap: number): VendorSpendCounter {
    return {
      key: `${VENDOR_SPEND_KEY_PREFIX}job:${jobId}:${scope}`,
      cap,
      ttlSeconds: VENDOR_SPEND_JOB_TTL_SECONDS,
      reason: VendorSkipReason.JOB_CAP,
    };
  }

  private dayCounter(scope: string, cap: number): VendorSpendCounter {
    const day = new Date().toISOString().slice(0, 10);
    return {
      key: `${VENDOR_SPEND_KEY_PREFIX}day:${day}:${scope}`,
      cap,
      ttlSeconds: VENDOR_SPEND_DAY_TTL_SECONDS,
      reason: VendorSkipReason.DAY_CAP,
    };
  }

  private add(counter: VendorSpendCounter, delta: number): Promise<number> {
    return this.redis.addToCounterBounded(
      counter.key,
      delta,
      counter.ttlSeconds,
      this.settings.call().spendRedisTimeoutMs,
    );
  }

  private async giveBack(held: readonly VendorSpendCounter[], microUsd: number): Promise<void> {
    await Promise.all(
      held.map(async (counter) => {
        try {
          await this.add(counter, -microUsd);
        } catch {
          this.logger.warn('vendor spend hold not handed back');
        }
      }),
    );
  }
}
