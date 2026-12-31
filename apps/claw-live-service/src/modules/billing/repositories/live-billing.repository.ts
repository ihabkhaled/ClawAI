import { Injectable } from '@nestjs/common';

import {
  type LiveBillingState,
  LiveChargeKind,
  LiveFeedEventKind,
  type LiveSessionState,
  type LiveUsageCharge,
  type LiveUsageMonth,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { LiveChargeInput, LiveSessionAdvance, LiveTx } from '../types/live-billing.types';

/**
 * The billing tables: LiveUsageMonth (free seconds), LiveUsageCharge (the
 * immutable ledger), LiveBillingState (grace) and the session's billing
 * counters. Writes that must commit together take a transaction client.
 */
@Injectable()
export class LiveBillingRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(work: (tx: LiveTx) => Promise<T>): Promise<T> {
    return this.prisma.transaction(work);
  }

  findCharge(idempotencyKey: string): Promise<LiveUsageCharge | null> {
    return this.prisma.orm.public.LiveUsageCharge.where({ idempotencyKey }).first();
  }

  async createCharge(tx: LiveTx, input: LiveChargeInput): Promise<void> {
    await tx.orm.public.LiveUsageCharge.create(input);
  }

  ensureMonth(userId: string, month: string): Promise<LiveUsageMonth> {
    return this.prisma.orm.public.LiveUsageMonth.upsert({
      create: { userId, month },
      update: {},
      conflictOn: ['userId', 'month'],
    });
  }

  findMonth(userId: string, month: string): Promise<LiveUsageMonth | null> {
    return this.prisma.orm.public.LiveUsageMonth.where({ userId, month }).first();
  }

  /** Whether the run wrote any summary: a card, a final summary or a report. */
  async runDeliveredSummary(runId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.LiveFeedEvent.where({ runId })
        .where((event) =>
          event.kind.in([
            LiveFeedEventKind.SUMMARY,
            LiveFeedEventKind.FINAL,
            LiveFeedEventKind.REPORT,
          ]),
        )
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  async findRunSessions(runId: string): Promise<Array<{ id: string; summary: boolean }>> {
    return this.prisma.orm.public.LiveViewerSession.where({ runId }).select('id', 'summary').all();
  }

  /** Seconds accrued and not settled yet: dropped, so they are never charged. */
  async dropPendingSeconds(sessionId: string): Promise<void> {
    await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId }).updateAndCount({
      pendingSeconds: 0,
    });
  }

  async findFreeCharges(sessionId: string, runId: string): Promise<LiveUsageCharge[]> {
    return this.prisma.orm.public.LiveUsageCharge.where({
      sessionId,
      runId,
      kind: LiveChargeKind.FREE,
    }).all();
  }

  /** Never below zero: a month already reset or purged is left alone. */
  async giveBackFreeSeconds(
    tx: LiveTx,
    userId: string,
    month: string,
    seconds: number,
  ): Promise<void> {
    await tx.orm.public.LiveUsageMonth.where({ userId, month })
      .where((row) => row.freeSecondsUsed.gte(seconds))
      .updateAndCount((row, { fns }) => ({
        freeSecondsUsed: fns.subtract(row.freeSecondsUsed, seconds),
      }));
  }

  /** Atomic conditional take: succeeds only while used + take stays within the plan's free seconds. */
  async takeFreeSeconds(
    tx: LiveTx,
    userId: string,
    month: string,
    take: number,
    freeLimit: number,
  ): Promise<boolean> {
    const result = await tx.orm.public.LiveUsageMonth.where({ userId, month })
      .where((row) => row.freeSecondsUsed.lte(freeLimit - take))
      .updateAndCount((row, { fns }) => ({
        freeSecondsUsed: fns.add(row.freeSecondsUsed, take),
      }));
    return result === 1;
  }

  async addPaidSeconds(tx: LiveTx, userId: string, month: string, seconds: number): Promise<void> {
    // Insert or add: the insert steps aside for a row another transaction wrote, then the add is atomic.
    const created = await tx.orm.public.LiveUsageMonth.createAndCount(
      [{ userId, month, paidSeconds: seconds }],
      { onConflict: 'skip' },
    );
    if (created === 1) return;
    await tx.orm.public.LiveUsageMonth.where({ userId, month }).updateAndCount((row, { fns }) => ({
      paidSeconds: fns.add(row.paidSeconds, seconds),
    }));
  }

  /** Commits a block on the session, fenced on the block index so a block advances once. */
  async advanceSession(tx: LiveTx, advance: LiveSessionAdvance): Promise<boolean> {
    const result = await tx.orm.public.LiveViewerSession.where({
      id: advance.sessionId,
      nextBlockIndex: advance.expectedBlockIndex,
    }).updateAndCount((session, { fns }) => ({
      pendingSeconds: fns.subtract(session.pendingSeconds, advance.seconds),
      billedSeconds: fns.add(session.billedSeconds, advance.seconds),
      nextBlockIndex: fns.add(session.nextBlockIndex, 1),
      ...(advance.state ? { state: advance.state } : {}),
      ...(advance.spentMicroUsd
        ? { spentMicroUsd: fns.add(session.spentMicroUsd, advance.spentMicroUsd) }
        : {}),
    }));
    return result === 1;
  }

  /** Stops AI for the session: new state (unless only dropping) and no pending seconds. */
  async stopSession(sessionId: string, state: LiveSessionState | null): Promise<void> {
    await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId })
      .where((session) => session.state.neq('DETACHED'))
      .updateAndCount({ pendingSeconds: 0, ...(state ? { state } : {}) });
  }

  async setSessionState(
    sessionId: string,
    from: LiveSessionState,
    to: LiveSessionState,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.LiveViewerSession.where({
      id: sessionId,
      state: from,
    }).updateAndCount({ state: to });
    return result === 1;
  }

  ensureBillingState(userId: string): Promise<LiveBillingState> {
    return this.prisma.orm.public.LiveBillingState.upsert({
      create: { userId },
      update: {},
      conflictOn: ['userId'],
    });
  }

  findBillingState(userId: string): Promise<LiveBillingState | null> {
    return this.prisma.orm.public.LiveBillingState.where({ userId }).first();
  }

  /** Opens a grace window only when none is consumed: the one atomic winner gets true. */
  async startGrace(userId: string, now: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.LiveBillingState.where({
      userId,
      graceConsumed: false,
    }).updateAndCount({ graceConsumed: true, graceStartedAt: now });
    return result === 1;
  }

  /** A successful paid block ends the exhaustion episode. */
  async resetGrace(userId: string): Promise<void> {
    await this.prisma.orm.public.LiveBillingState.where({
      userId,
      graceConsumed: true,
    }).updateAndCount({ graceConsumed: false, graceStartedAt: null });
  }
}
