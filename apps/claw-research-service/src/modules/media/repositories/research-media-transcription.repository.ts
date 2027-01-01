import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { withoutNulDeep } from '../../../common/utilities/without-nul.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ResearchCostStatus } from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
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
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${SPEECH_LOCK_KEY}, 0))`
          .affectedCount()
          .build(),
      );
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.userId}, 0))`
          .affectedCount()
          .build(),
      );
      const decision = decide(await this.usageOf(tx, input.window));
      if (!decision.allowed) {
        return decision;
      }
      const row = await tx.orm.public.ResearchMediaTranscription.create({
        userId: input.userId,
        runId: input.runId,
        status: SpeechJobStatus.RUNNING,
        heldSeconds: decision.seconds,
        heldMicroUsd: BigInt(decision.maxCostMicroUsd),
        startedAt: input.startedAt,
      });
      return { ...decision, id: row.id };
    });
  }

  async close(id: string, settlement: SpeechSettlement, completedAt: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ResearchMediaTranscription.where({ id }).updateFirst({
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
      }),
      'ResearchMediaTranscription',
    );
  }

  async deleteStartedBefore(before: Date): Promise<number> {
    const removed = await this.prisma.orm.public.ResearchMediaTranscription.where((transcription) =>
      transcription.startedAt.lt(before),
    ).deleteAndCount();
    return removed;
  }

  private async usageOf(tx: PrismaSession, window: SpeechUsageWindow): Promise<SpeechUsage> {
    const month = await tx.orm.public.ResearchMediaTranscription.where({ userId: window.userId })
      .where((transcription) => transcription.startedAt.gte(window.monthStart))
      .aggregate((agg) => ({ sumBilledSeconds: agg.sum('billedSeconds') }));
    const running = await tx.orm.public.ResearchMediaTranscription.where({
      userId: window.userId,
      status: SpeechJobStatus.RUNNING,
    })
      .where((transcription) => transcription.startedAt.gte(window.heldSince))
      .aggregate((agg) => ({
        sumHeldSeconds: agg.sum('heldSeconds'),
        sumHeldMicroUsd: agg.sum('heldMicroUsd'),
      }));
    const day = await tx.orm.public.ResearchMediaTranscription.where((transcription) =>
      transcription.startedAt.gte(window.dayStart),
    ).aggregate((agg) => ({ sumCostMicroUsd: agg.sum('costMicroUsd') }));
    const dayHeld = await tx.orm.public.ResearchMediaTranscription.where({
      status: SpeechJobStatus.RUNNING,
    })
      .where((transcription) => transcription.startedAt.gte(window.heldSince))
      .aggregate((agg) => ({ sumHeldMicroUsd: agg.sum('heldMicroUsd') }));
    const spent = await tx.orm.public.ResearchCostEntry.where({ userId: window.userId })
      .where((entry) => entry.startedAt.gte(window.monthStart))
      .aggregate((agg) => ({ sumCostMicroUsd: agg.sum('costMicroUsd') }));
    const deepHeld = await tx.orm.public.ResearchCostEntry.where({
      userId: window.userId,
      status: ResearchCostStatus.RUNNING,
    })
      .where((entry) => entry.startedAt.gte(window.heldSince))
      .aggregate((agg) => ({ sumHeldMicroUsd: agg.sum('heldMicroUsd') }));
    return {
      userMonthSeconds: (month.sumBilledSeconds ?? 0) + (running.sumHeldSeconds ?? 0),
      platformDayMicroUsd: Number(day.sumCostMicroUsd ?? 0) + Number(dayHeld.sumHeldMicroUsd ?? 0),
      userMonthSpentMicroUsd: Number(spent.sumCostMicroUsd ?? 0),
      userHeldMicroUsd:
        Number(deepHeld.sumHeldMicroUsd ?? 0) + Number(running.sumHeldMicroUsd ?? 0),
    };
  }
}
