import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { AuthMetricsService } from '../../metrics/services/auth-metrics.service';
import { randomUUID } from 'node:crypto';
import { QuotaRejectionWindow } from '../../../common/enums/quota-rejection-window.enum';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { TokenLedgerRepository } from '../repositories/token-ledger.repository';
import { WeightedUsageRepository } from '../repositories/weighted-usage.repository';
import {
  quotaKey,
  quotaWindowKey,
  secondsUntilEndOfUtcDay,
  secondsUntilEndOfWindow,
  tokenHoldTtlSeconds,
  utcDateString,
} from '../constants/quota.constants';
import { QuotaWindow } from '@claw/shared-types';
import { LEGACY_QUOTA_WINDOWS, NON_DAY_QUOTA_WINDOWS } from '../constants/quota-window.constants';
import { limitForWindow, periodKeyForWindow } from '../utilities/quota-window.utility';
import {
  ADJUST_QUOTA_LUA,
  GIVE_BACK_TOKENS_LUA,
  RESERVE_QUOTA_LUA,
  RESERVE_TOKEN_HOLD_LUA,
  SETTLE_TOKEN_HOLD_LUA,
  TOKEN_HOLD_SETTLED,
  tokenHoldKey,
  tokenRefundMarkerKey,
} from '../constants/quota-redis.constants';
import {
  buildAdjustArgv,
  buildPeriodKeys,
  buildQuotaKeys,
  buildReserveArgv,
  parseReserveOutcome,
  readQuotaCounterTtls,
} from '../utilities/quota-reservation.utility';
import { type ChargeToGiveBack } from '../types/file-try-refund.types';
import { splitSettledPrompt } from '../utilities/settled-usage-slices.utility';
import {
  type FinalizeInput,
  type JobHoldLimits,
  type QuotaAdjustmentDeltas,
  type QuotaLimits,
  type QuotaSnapshot,
  type QuotaWindowLimits,
  type QuotaWindowUsage,
  type ReserveResult,
  type TokenHold,
  type WeightedFinalizeInput,
  type WeightedReservationInput,
  type WeightedReserveResult,
} from '../types/quota.types';

@Injectable()
export class QuotaService {
  private readonly logger = new Logger(QuotaService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly ledger: TokenLedgerRepository,
    private readonly weightedUsage: WeightedUsageRepository,
    private readonly settings: CachedSettingsReader,
    @Optional() private readonly metrics?: AuthMetricsService,
  ) {}

  // Reads all three legacy windows, not just the day. `remaining` stays the
  // DAY figure so every existing consumer keeps its meaning; `windows` is what
  // enforcement should read.
  async getSnapshot(userId: string, limits: QuotaWindowLimits): Promise<QuotaSnapshot> {
    const now = new Date();
    const windows = await Promise.all(
      LEGACY_QUOTA_WINDOWS.map(async (window) => this.readWindow(userId, window, limits, now)),
    );
    const dayUsed = windows.find((w) => w.window === QuotaWindow.DAY)?.used ?? 0;
    return {
      dailyLimit: limits.daily,
      used: dayUsed,
      remaining: Math.max(0, limits.daily - dayUsed),
      windows,
    };
  }

  /**
   * The money limit, beside the token windows (REQ-QUOTA-001): has this month's real provider cost reached the
   * plan's ceiling? `null` = no limit, `0` = blocked. A failed read throws, as a token window read does, so the
   * request is refused rather than let through. A platform-paid call still running is in it at its expected cost.
   */
  async isProviderCostReached(
    userId: string,
    ceilingMicroUsd: bigint | null,
    now: Date = new Date(),
  ): Promise<boolean> {
    if (ceilingMicroUsd === null) {
      return false;
    }
    if (ceilingMicroUsd <= 0n) {
      return true;
    }
    const spent = await this.weightedUsage.sumPlatformCostMicroUsd(userId, now);
    return spent >= ceilingMicroUsd;
  }

  private async readWindow(
    userId: string,
    window: QuotaWindow,
    limits: QuotaWindowLimits,
    now: Date,
  ): Promise<QuotaWindowUsage> {
    const raw = await this.redis.get(
      quotaWindowKey(userId, window, periodKeyForWindow(window, now)),
    );
    return {
      window,
      limit: limitForWindow(window, limits),
      used: raw ? Number.parseInt(raw, 10) : 0,
    };
  }

  // Every window counter moves together, and each gets its reset TTL on first
  // write. Before this, finalize() incremented the day key without ever setting
  // an expiry, so a user whose first write of the day came from finalize (the
  // chat path — it never calls reserve) carried the counter forever.
  private async applyWindowDelta(userId: string, delta: number, now: Date): Promise<void> {
    await this.incrementWindows(userId, delta, now, LEGACY_QUOTA_WINDOWS);
  }

  // reserve() already moved the day counter atomically (INCRBY then check), so
  // only the other windows are left to follow it.
  private async applyNonDayWindowDelta(userId: string, delta: number, now: Date): Promise<void> {
    await this.incrementWindows(userId, delta, now, NON_DAY_QUOTA_WINDOWS);
  }

  private async incrementWindows(
    userId: string,
    delta: number,
    now: Date,
    windows: readonly QuotaWindow[],
  ): Promise<void> {
    if (delta === 0) {
      return;
    }
    const client = this.redis.getClient();
    for (const window of windows) {
      const key = quotaWindowKey(userId, window, periodKeyForWindow(window, now));
      const total = await (delta > 0 ? client.incrby(key, delta) : client.decrby(key, -delta));
      if (total === delta) {
        await client.expire(key, secondsUntilEndOfWindow(window, now));
      }
    }
  }

  // Atomically reserve `estimate` tokens. INCRBY is atomic, so concurrent
  // requests can't both slip past the last slot — if the post-increment total
  // exceeds the limit we DECRBY (release) and reject.
  async reserve(
    userId: string,
    dailyLimit: number,
    estimate: number,
    holdId?: string,
  ): Promise<ReserveResult> {
    const now = new Date();
    if (holdId !== undefined) {
      return this.reserveHold({ userId, estimate, reservedAt: now.toISOString() }, dailyLimit, {
        holdId,
        now,
      });
    }
    const date = utcDateString(now);
    const key = quotaKey(userId, date);
    const client = this.redis.getClient();
    const total = await client.incrby(key, estimate);
    // First write of the day → set TTL so the counter resets at UTC midnight.
    if (total === estimate) {
      await client.expire(key, secondsUntilEndOfUtcDay(now));
    }
    if (total > dailyLimit) {
      await client.decrby(key, estimate);
      return this.exceeded(userId, dailyLimit, Math.max(0, total - estimate));
    }
    await this.applyNonDayWindowDelta(userId, estimate, now);
    return { ok: true, reservationId: randomUUID(), estimate };
  }

  /**
   * The hold of a long job: the plan's money limit (REQ-QUOTA-001), then the day window. A refusal has the shape
   * of a used-up day, which every caller already handles. A hold this id already took is answered again whatever
   * was spent since: refusing the retry would make the caller forget a hold that still counts.
   */
  async reserveForJob(
    userId: string,
    limits: JobHoldLimits,
    estimate: number,
    holdId?: string,
  ): Promise<ReserveResult> {
    const taken = holdId !== undefined && (await this.redis.get(tokenHoldKey(holdId))) !== null;
    if (!taken && (await this.isProviderCostReached(userId, limits.providerCostCeilingMicroUsd))) {
      this.logger.warn(`reserveForJob: monthly usage limit reached user=${userId}`);
      const { dailyLimit } = limits;
      const { used } = await this.getSnapshot(userId, {
        daily: dailyLimit,
        weekly: null,
        monthly: null,
      });
      return { ...this.exceeded(userId, dailyLimit, used), providerCostReached: true };
    }
    // With bought credit the hold is taken whatever is left and the day keeps counting.
    const dailyLimit =
      limits.boughtCreditContinues === true ? Number.MAX_SAFE_INTEGER : limits.dailyLimit;
    return this.reserve(userId, dailyLimit, estimate, holdId);
  }

  private exceeded(
    userId: string,
    dailyLimit: number,
    used: number,
  ): Extract<ReserveResult, { ok: false }> {
    this.logger.warn(`reserve: quota exceeded user=${userId} used=${used} limit=${dailyLimit}`);
    return {
      ok: false,
      reason: 'QUOTA_EXCEEDED',
      snapshot: {
        dailyLimit,
        used,
        remaining: Math.max(0, dailyLimit - used),
        windows: [{ window: QuotaWindow.DAY, limit: dailyLimit, used }],
      },
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Named token holds. A job that runs for minutes, over a restart or over
  // midnight must be settled once, against the periods it was reserved in.
  // ───────────────────────────────────────────────────────────────────────────

  private static holdKeys(holdId: string, userId: string, at: Date): string[] {
    return [
      tokenHoldKey(holdId),
      ...LEGACY_QUOTA_WINDOWS.map((window) =>
        quotaWindowKey(userId, window, periodKeyForWindow(window, at)),
      ),
    ];
  }

  private async reserveHold(
    hold: TokenHold,
    dailyLimit: number,
    { holdId, now }: { holdId: string; now: Date },
  ): Promise<ReserveResult> {
    const keys = QuotaService.holdKeys(holdId, hold.userId, now);
    const argv = [
      hold.estimate,
      dailyLimit,
      JSON.stringify(hold),
      tokenHoldTtlSeconds(now),
      ...LEGACY_QUOTA_WINDOWS.map((window) => secondsUntilEndOfWindow(window, now)),
    ];
    const answer = (await this.redis
      .getClient()
      .eval(RESERVE_TOKEN_HOLD_LUA, keys.length, ...keys, ...argv)) as [number, string];
    return answer[0] === 0
      ? this.exceeded(hold.userId, dailyLimit, Number(answer[1]))
      : { ok: true, reservationId: holdId, estimate: hold.estimate };
  }

  /**
   * Closes a hold, whoever comes first. `reservedAt` names its day, week and month; null when Redis no longer knows
   * the hold (its counters are gone with it, or it was never taken) or when it was closed before.
   */
  private async settleHold(
    holdId: string,
    userId: string,
    actualTokens: number,
  ): Promise<{ closedBefore: boolean; reservedAt: Date | null }> {
    const stored = await this.redis.get(tokenHoldKey(holdId));
    if (stored === null) {
      return { closedBefore: false, reservedAt: null };
    }
    if (stored === TOKEN_HOLD_SETTLED) {
      return { closedBefore: true, reservedAt: null };
    }
    const hold = JSON.parse(stored) as TokenHold;
    if (hold.userId !== userId) {
      this.logger.error(`settleHold: hold ${holdId} is not of user=${userId}`);
      return { closedBefore: true, reservedAt: null };
    }
    const reservedAt = new Date(hold.reservedAt);
    const keys = QuotaService.holdKeys(holdId, userId, reservedAt);
    const closed = await this.redis
      .getClient()
      .eval(SETTLE_TOKEN_HOLD_LUA, keys.length, ...keys, actualTokens - hold.estimate);
    return closed === 1
      ? { closedBefore: false, reservedAt }
      : { closedBefore: true, reservedAt: null };
  }

  // Reconcile the reservation with actual usage: adjust the Redis counter by
  // (actual - estimate) and persist to the durable ledger. False when the named
  // hold was settled before: nothing is counted twice.
  async finalize(input: FinalizeInput): Promise<boolean> {
    let now = new Date();
    if (input.holdId === undefined) {
      await this.applyWindowDelta(input.userId, input.actualTotalTokens - input.estimate, now);
    } else {
      const outcome = await this.settleHold(input.holdId, input.userId, input.actualTotalTokens);
      if (outcome.closedBefore) {
        this.logger.warn(`finalize: hold ${input.holdId} was settled before`);
        return false;
      }
      if (outcome.reservedAt === null) {
        // The estimate is gone from the counters too, so the whole usage is counted now.
        await this.applyWindowDelta(input.userId, input.actualTotalTokens, now);
      } else {
        now = outcome.reservedAt;
      }
    }
    this.metrics?.recordModelRequest(input.clientKind);
    const date = utcDateString(now);
    await this.ledger.addUsage({
      userId: input.userId,
      planId: input.planId,
      date,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      totalTokens: input.actualTotalTokens,
      // A call of a file try keeps what was counted, in the periods it was counted in, so it can be given back.
      ...(input.chargeId === undefined
        ? {}
        : {
            charge: {
              chargeId: input.chargeId,
              dayKey: periodKeyForWindow(QuotaWindow.DAY, now),
              weekKey: periodKeyForWindow(QuotaWindow.WEEK, now),
              monthKey: periodKeyForWindow(QuotaWindow.MONTH, now),
            },
          }),
    });
    if (!(await this.recordedByCreditHold(input))) {
      await this.recordAttribution(input, now);
    }
    this.logger.debug(
      `finalize: user=${input.userId} actual=${input.actualTotalTokens} estimate=${input.estimate}`,
    );
    return true;
  }

  /**
   * Takes the tokens of one charged call off the day, week and month counters they were counted in, once however
   * often it is asked for. A period that is over is not touched: its counter is gone, and the one running now never
   * gains for it. Never below zero. The daily ledger is the caller's, in the step that marks the charge refunded.
   */
  async giveBackToWindows(charge: ChargeToGiveBack): Promise<boolean> {
    const keys = [
      tokenRefundMarkerKey(charge.id),
      quotaWindowKey(charge.userId, QuotaWindow.DAY, charge.dayKey),
      quotaWindowKey(charge.userId, QuotaWindow.WEEK, charge.weekKey),
      quotaWindowKey(charge.userId, QuotaWindow.MONTH, charge.monthKey),
    ];
    const moved = await this.redis
      .getClient()
      .eval(
        GIVE_BACK_TOKENS_LUA,
        keys.length,
        ...keys,
        charge.totalTokens,
        tokenHoldTtlSeconds(new Date()),
      );
    return moved === 1;
  }

  // A metered call already has its usage row: the credit hold wrote it and
  // settled it. Writing the attribution row as well counted every such call
  // twice in statistics. The claim is checked here, not trusted: every named id
  // must be a FINALIZED hold of this user, and a check that cannot be made
  // keeps the row, so a call is never lost from statistics.
  private async recordedByCreditHold(input: FinalizeInput): Promise<boolean> {
    const holdIds = [...new Set(input.settledReservationIds ?? [])];
    if (holdIds.length === 0) {
      return false;
    }
    try {
      return (await this.weightedUsage.countSettledHolds(input.userId, holdIds)) === holdIds.length;
    } catch (error) {
      this.logger.warn(
        `finalize: credit hold check failed, keeping the attribution row — ${(error as Error).message}`,
      );
      return false;
    }
  }

  // Best effort: attribution is reporting, the quota and ledger writes above are
  // the source of truth, so a failure here must not fail a settled request.
  private async recordAttribution(input: FinalizeInput, now: Date): Promise<void> {
    const slices = splitSettledPrompt(input);
    try {
      await this.weightedUsage.recordSettledUsage({
        userId: input.userId,
        planId: input.planId,
        provider: input.provider,
        model: input.model,
        rawInputTokens: slices.freshTokens,
        rawCachedTokens: slices.cachedTokens,
        rawCacheWriteTokens: slices.cacheWriteTokens,
        rawReasoningTokens: input.reasoningTokens,
        rawOutputTokens: input.outputTokens,
        weightedTokens: input.actualTotalTokens,
        actualCostMicroUsd: input.costMicroUsd,
        clientKind: input.clientKind,
        ...buildPeriodKeys(now),
      });
    } catch (error) {
      this.logger.warn(`finalize: attribution row not written — ${(error as Error).message}`);
    }
  }

  // Release a reservation when the request failed before consuming tokens.
  // False when the named hold was settled before or never taken.
  async release(userId: string, estimate: number, holdId?: string): Promise<boolean> {
    if (holdId !== undefined) {
      return (await this.settleHold(holdId, userId, 0)).reservedAt !== null;
    }
    const now = new Date();
    await this.applyWindowDelta(userId, -estimate, now);
    this.logger.debug(`release: user=${userId} estimate=${estimate}`);
    return true;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Weighted, multi-window reservation
  //
  // Day, week, month, provider-cost ceiling, concurrency, chats and messages are
  // all checked in a SINGLE Lua script. Checking them with separate commands
  // would let two concurrent requests both observe the last free slot.
  // ───────────────────────────────────────────────────────────────────────────

  async reserveWeighted(
    input: WeightedReservationInput,
    limits: QuotaLimits,
  ): Promise<WeightedReserveResult> {
    this.logger.debug(
      `reserveWeighted: user=${input.userId} model=${input.model} weighted=${input.estimatedWeightedTokens}`,
    );
    const now = new Date();
    const periods = buildPeriodKeys(now);
    const keys = buildQuotaKeys(input.userId, periods);
    const argv = buildReserveArgv(limits, input, now, readQuotaCounterTtls(this.settings));
    const outcome = await this.evaluateReservation(keys, argv);
    if (!outcome.ok) {
      this.logger.warn(
        `reserveWeighted: rejected user=${input.userId} window=${outcome.window} limit=${outcome.limit}`,
      );
      return outcome;
    }
    return this.persistReservation(input, periods, keys);
  }

  // Fails CLOSED: an unparseable Lua reply rejects the request rather than
  // waving it through on a Redis fault.
  private async evaluateReservation(
    keys: string[],
    argv: string[],
  ): Promise<WeightedReserveResult> {
    const raw = await this.redis.getClient().eval(RESERVE_QUOTA_LUA, keys.length, ...keys, ...argv);
    const parsed = parseReserveOutcome(raw);
    if (parsed === null) {
      this.logger.error('evaluateReservation: unrecognised Lua reply — failing closed');
      return { ok: false, window: QuotaRejectionWindow.DAY, current: 0, limit: 0 };
    }
    return parsed;
  }

  // The Redis counters have already moved at this point, so a failed ledger
  // write must give the quota back rather than silently charge the user.
  private async persistReservation(
    input: WeightedReservationInput,
    periods: { dayKey: string; weekKey: string; monthKey: string },
    keys: string[],
  ): Promise<WeightedReserveResult> {
    const reservationId = randomUUID();
    try {
      await this.weightedUsage.createReservation({ reservationId, input, ...periods });
    } catch (error) {
      await this.adjust(keys, {
        weightedTokenDelta: -input.estimatedWeightedTokens,
        costMicroUsdDelta: -input.estimatedCostMicroUsd,
        concurrencyDelta: -input.concurrencyDelta,
        chatsDelta: -input.chatsDelta,
        messagesDelta: -input.messagesDelta,
        creditGrantDelta: -input.creditGrantMicroUsd,
        creditPurchasedDelta: -input.creditPurchasedMicroUsd,
      });
      this.logger.error(`persistReservation: failed — ${(error as Error).message}`);
      throw error;
    }
    return { ok: true, reservationId, estimatedWeightedTokens: input.estimatedWeightedTokens };
  }

  private async adjust(keys: string[], deltas: QuotaAdjustmentDeltas): Promise<void> {
    await this.redis
      .getClient()
      .eval(ADJUST_QUOTA_LUA, keys.length, ...keys, ...buildAdjustArgv(deltas));
  }

  private static keysForRecord(record: {
    userId: string;
    dayKey: string;
    weekKey: string;
    monthKey: string;
  }): string[] {
    return buildQuotaKeys(record.userId, {
      dayKey: record.dayKey,
      weekKey: record.weekKey,
      monthKey: record.monthKey,
    });
  }

  // Reconciles estimate against actual, in whichever direction the difference
  // falls, and frees the concurrency slot. Chats and messages were genuinely
  // consumed, so they stay charged.
  async finalizeWeighted(input: WeightedFinalizeInput): Promise<void> {
    const record = await this.weightedUsage.findByReservationId(input.reservationId);
    if (!record) {
      this.logger.warn(`finalizeWeighted: unknown reservation ${input.reservationId}`);
      return;
    }
    // The credit deltas give the HOLD back rather than reconciling it. Settled
    // PAYG spend is subtracted from the wallet in Postgres, so reconciling the
    // Redis hold counter too would charge the same dollars twice.
    await this.adjust(QuotaService.keysForRecord(record), {
      weightedTokenDelta: input.actualWeightedTokens - record.weightedTokens,
      costMicroUsdDelta: input.actualCostMicroUsd - record.estimatedCostMicroUsd,
      concurrencyDelta: -1,
      chatsDelta: 0,
      messagesDelta: 0,
      creditGrantDelta: -record.creditGrantMicroUsd,
      creditPurchasedDelta: -record.creditPurchasedMicroUsd,
    });
    await this.weightedUsage.finalize(input);
    this.logger.log(
      `finalizeWeighted: reservation=${input.reservationId} weighted=${input.actualWeightedTokens}`,
    );
  }

  // Give everything back when the request failed before the user got a result.
  async releaseWeighted(reservationId: string): Promise<void> {
    const record = await this.weightedUsage.findByReservationId(reservationId);
    if (!record) {
      this.logger.warn(`releaseWeighted: unknown reservation ${reservationId}`);
      return;
    }
    await this.adjust(QuotaService.keysForRecord(record), {
      weightedTokenDelta: -record.weightedTokens,
      costMicroUsdDelta: -record.estimatedCostMicroUsd,
      concurrencyDelta: -1,
      chatsDelta: 0,
      messagesDelta: 0,
      creditGrantDelta: -record.creditGrantMicroUsd,
      creditPurchasedDelta: -record.creditPurchasedMicroUsd,
    });
    await this.weightedUsage.markReleased(reservationId);
    this.logger.debug(`releaseWeighted: reservation=${reservationId}`);
  }
}
