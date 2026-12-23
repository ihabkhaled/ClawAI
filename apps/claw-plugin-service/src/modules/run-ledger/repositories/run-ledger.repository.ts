import { Injectable } from '@nestjs/common';

import { RunClaimState } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { ClaimRow, NewClaim, RunKey, SettleClaim } from '../types/run-ledger.types';

/**
 * The run ledger's table. Every read and write names the owner (`userId`); another user's rows are never seen. The
 * conditional updates (still CLAIMED) and the unique keys are what make two lanes racing end with one winner.
 */
@Injectable()
export class RunLedgerRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The row that elected the owning loop of this run, tool and target. */
  findOwnerRow(ownerKey: string): Promise<ClaimRow | null> {
    return this.prisma.pluginRunClaim.findUnique({ where: { ownerKey } });
  }

  findById(userId: string, id: string): Promise<ClaimRow | null> {
    return this.prisma.pluginRunClaim.findFirst({ where: { id, userId } });
  }

  findByOrdinal(key: RunKey, ordinal: number): Promise<ClaimRow | null> {
    return this.prisma.pluginRunClaim.findFirst({ where: { ...key, ordinal } });
  }

  /** The owner's most recent call of this tool in the run. */
  findLatest(key: RunKey): Promise<ClaimRow | null> {
    return this.prisma.pluginRunClaim.findFirst({ where: key, orderBy: { ordinal: 'desc' } });
  }

  /**
   * Inserts the claim unless one of the unique keys is taken. True when this call won: the caller then holds the
   * claim and may run the tool; false means somebody else's row is there and the caller reads it.
   */
  async insert(claim: NewClaim): Promise<boolean> {
    const result = await this.prisma.pluginRunClaim.createMany({
      data: [{ ...claim, state: RunClaimState.CLAIMED }],
      skipDuplicates: true,
    });
    return result.count === 1;
  }

  /** CLAIMED -> SETTLED once. False when it was already settled or released. */
  async settle(userId: string, id: string, settle: SettleClaim, now: Date): Promise<boolean> {
    const result = await this.prisma.pluginRunClaim.updateMany({
      where: { id, userId, state: RunClaimState.CLAIMED },
      data: { ...settle, state: RunClaimState.SETTLED, settledAt: now },
    });
    return result.count === 1;
  }

  /** A claim whose call never reached the platform: it is removed so another call may take its place. */
  async release(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.pluginRunClaim.deleteMany({
      where: { id, userId, state: RunClaimState.CLAIMED },
    });
    return result.count === 1;
  }

  /** A claim that stayed CLAIMED past the stale time: its result is not known. */
  async markUnknown(userId: string, id: string, now: Date): Promise<void> {
    await this.prisma.pluginRunClaim.updateMany({
      where: { id, userId, state: RunClaimState.CLAIMED },
      data: {
        state: RunClaimState.SETTLED,
        unknown: true,
        outcome: 'ERROR',
        settledAt: now,
      },
    });
  }

  /**
   * The rows of one run, tool and target that are expired at the caller's own `now`. A fresh claim another caller made
   * a moment ago is never touched, so two callers that both saw the old owner expired cannot both win.
   */
  async deleteExpiredRunTool(key: RunKey, now: Date): Promise<void> {
    await this.prisma.pluginRunClaim.deleteMany({ where: { ...key, expiresAt: { lte: now } } });
  }

  /**
   * The owner row lives as long as the newest call of its loop: lengthens it, never shortens it and never revives a
   * row that has already expired.
   */
  async extendOwner(ownerKey: string, expiresAt: Date, now: Date): Promise<void> {
    await this.prisma.pluginRunClaim.updateMany({
      where: { ownerKey, expiresAt: { gt: now, lt: expiresAt } },
      data: { expiresAt },
    });
  }

  async deleteExpired(now: Date): Promise<number> {
    const result = await this.prisma.pluginRunClaim.deleteMany({
      where: { expiresAt: { lt: now } },
    });
    return result.count;
  }

  /** Account deletion: everything of this user. */
  async deleteForUser(userId: string): Promise<number> {
    const result = await this.prisma.pluginRunClaim.deleteMany({ where: { userId } });
    return result.count;
  }
}
