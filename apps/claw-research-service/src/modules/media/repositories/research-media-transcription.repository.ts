import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Prisma, ResearchCostStatus } from '../../../generated/prisma';
import { SPEECH_LOCK_KEY } from '../constants/media-speech.constants';
import { SpeechJobStatus } from '../enums/speech-job-status.enum';
import type {
  SpeechDecision,
  SpeechOpenInput,
  SpeechReservation,
  SpeechSettlement,
  SpeechUsage,
  SpeechUsageWindow,
} from '../types/media-speech.types';

/**
 * One row per linked recording the platform agreed to pay for. It is both the reservation and the
 * per-item record: counts, money, provider and model only. Never an address, a name or any text.
 */
@Injectable()
export class ResearchMediaTranscriptionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Reads the usage, lets the caller decide and writes the hold, under one platform-wide lock:
   * two runs started together cannot both take the last minute or the last cent. The user's ledger
   * lock is taken second, the one research admission takes alone, so the two cannot deadlock.
   */
  async openLocked(
    input: SpeechOpenInput,
    decide: (usage: SpeechUsage) => SpeechDecision,
  ): Promise<SpeechReservation> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${SPEECH_LOCK_KEY}, 0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.userId}, 0))`;
      const decision = decide(await this.usageOf(tx, input.window));
      if (!decision.allowed) {
        return decision;
      }
      const row = await tx.researchMediaTranscription.create({
        data: {
          userId: input.userId,
          runId: input.runId,
          status: SpeechJobStatus.RUNNING,
          heldSeconds: decision.seconds,
          heldMicroUsd: BigInt(decision.maxCostMicroUsd),
          startedAt: input.startedAt,
        },
      });
      return { ...decision, id: row.id };
    });
  }

  async close(id: string, settlement: SpeechSettlement, completedAt: Date): Promise<void> {
    await this.prisma.researchMediaTranscription.update({
      where: { id },
      data: {
        status: SpeechJobStatus.FINISHED,
        heldSeconds: 0,
        heldMicroUsd: BigInt(0),
        billedSeconds: settlement.billedSeconds,
        costMicroUsd: BigInt(settlement.costMicroUsd),
        costKnown: settlement.costKnown,
        result: withoutNulDeep(settlement.result),
        provider: settlement.provider,
        model: settlement.model,
        completedAt,
      },
    });
  }

  async deleteStartedBefore(before: Date): Promise<number> {
    const removed = await this.prisma.researchMediaTranscription.deleteMany({
      where: { startedAt: { lt: before } },
    });
    return removed.count;
  }

  private async usageOf(
    tx: Prisma.TransactionClient,
    window: SpeechUsageWindow,
  ): Promise<SpeechUsage> {
    const held = { status: SpeechJobStatus.RUNNING, startedAt: { gte: window.heldSince } };
    const month = await tx.researchMediaTranscription.aggregate({
      where: { userId: window.userId, startedAt: { gte: window.monthStart } },
      _sum: { billedSeconds: true },
    });
    const running = await tx.researchMediaTranscription.aggregate({
      where: { userId: window.userId, ...held },
      _sum: { heldSeconds: true, heldMicroUsd: true },
    });
    const day = await tx.researchMediaTranscription.aggregate({
      where: { startedAt: { gte: window.dayStart } },
      _sum: { costMicroUsd: true },
    });
    const dayHeld = await tx.researchMediaTranscription.aggregate({
      where: held,
      _sum: { heldMicroUsd: true },
    });
    const spent = await tx.researchCostEntry.aggregate({
      where: { userId: window.userId, startedAt: { gte: window.monthStart } },
      _sum: { costMicroUsd: true },
    });
    const deepHeld = await tx.researchCostEntry.aggregate({
      where: {
        userId: window.userId,
        status: ResearchCostStatus.RUNNING,
        startedAt: { gte: window.heldSince },
      },
      _sum: { heldMicroUsd: true },
    });
    return {
      userMonthSeconds: (month._sum.billedSeconds ?? 0) + (running._sum.heldSeconds ?? 0),
      platformDayMicroUsd:
        Number(day._sum.costMicroUsd ?? 0) + Number(dayHeld._sum.heldMicroUsd ?? 0),
      userMonthSpentMicroUsd: Number(spent._sum.costMicroUsd ?? 0),
      userHeldMicroUsd:
        Number(deepHeld._sum.heldMicroUsd ?? 0) + Number(running._sum.heldMicroUsd ?? 0),
    };
  }
}
