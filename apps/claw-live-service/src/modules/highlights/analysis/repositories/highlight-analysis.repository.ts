import { Injectable } from '@nestjs/common';

import {
  HighlightStage,
  HighlightTranscriptSource,
  HighlightTranscriptTiming,
  HighlightWorkUnitStatus,
  Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import {
  HIGHLIGHT_OBSERVE_MAX_SEGMENTS,
  HIGHLIGHT_STT_BLOCKED_COST_PREFIX,
} from '../constants/highlight-analysis.constants';
import { HighlightNeighbourSide } from '../enums/highlight-neighbour-side.enum';
import type {
  HighlightObservationRow,
  HighlightSegmentRow,
  HighlightSpeechCostRow,
  HighlightTimeRange,
  HighlightTranscribedPiece,
} from '../types/highlight-analysis.types';

/** What TRANSCRIBE and OBSERVE read and write. Every write is safe to run again. */
@Injectable()
export class HighlightAnalysisRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The stored Json of the signal buckets `[first, last]`; every one when both are absent. */
  async listSignalData(jobId: string, first?: number, last?: number): Promise<unknown[]> {
    const rows = await this.prisma.highlightSignalBucket.findMany({
      where: {
        jobId,
        bucketIndex: { gte: first ?? 0, ...(last === undefined ? {} : { lte: last }) },
      },
      orderBy: { bucketIndex: 'asc' },
      select: { data: true },
    });
    return rows.map((row) => row.data);
  }

  /** The stored results of the finished SCAN units: they list the sweep sheets. */
  async listScanResults(jobId: string): Promise<unknown[]> {
    const rows = await this.prisma.highlightWorkUnit.findMany({
      where: { jobId, stage: HighlightStage.SCAN, status: HighlightWorkUnitStatus.DONE },
      select: { result: true },
    });
    return rows.map((row) => row.result);
  }

  listSpeech(jobId: string, range: HighlightTimeRange): Promise<HighlightSegmentRow[]> {
    return this.prisma.highlightTranscriptSegment.findMany({
      where: { jobId, startMs: { lt: range.endMs }, endMs: { gt: range.startMs } },
      orderBy: { seq: 'asc' },
      take: HIGHLIGHT_OBSERVE_MAX_SEGMENTS,
      select: { seq: true, startMs: true, endMs: true, text: true, pauses: true, wordStops: true },
    });
  }

  /** The stored row that starts nearest before `startMs`, or after it. */
  findNeighbourSegment(
    tx: FencedTx,
    jobId: string,
    startMs: number,
    side: HighlightNeighbourSide,
  ): Promise<HighlightSegmentRow | null> {
    const isBefore = side === HighlightNeighbourSide.BEFORE;
    return tx.highlightTranscriptSegment.findFirst({
      where: { jobId, startMs: isBefore ? { lt: startMs } : { gt: startMs } },
      orderBy: { startMs: isBefore ? 'desc' : 'asc' },
      select: { seq: true, startMs: true, endMs: true, text: true },
    });
  }

  async saveSegment(
    tx: FencedTx,
    jobId: string,
    segment: Omit<HighlightTranscribedPiece, 'cost'>,
  ): Promise<void> {
    const data = {
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text,
      language: segment.language,
      isLyric: segment.isLyric,
      source: HighlightTranscriptSource.STT,
      // Speech-to-text gives no word times: the chunk's edges and its pauses are what is measured.
      timing: HighlightTranscriptTiming.CHUNK,
      pauses: segment.pauses ?? Prisma.DbNull,
      wordStops: segment.wordStops ?? Prisma.DbNull,
    };
    await tx.highlightTranscriptSegment.upsert({
      where: { jobId_seq: { jobId, seq: segment.seq } },
      create: { jobId, seq: segment.seq, ...data },
      update: data,
    });
  }

  async setSegmentText(tx: FencedTx, jobId: string, seq: number, text: string): Promise<void> {
    await tx.highlightTranscriptSegment.updateMany({ where: { jobId, seq }, data: { text } });
  }

  async removeSegment(tx: FencedTx, jobId: string, seq: number): Promise<void> {
    await tx.highlightTranscriptSegment.deleteMany({ where: { jobId, seq } });
  }

  /** The transcript's cost, in the unit's commit: a backstop for the write made on arrival. */
  recordTranscriptionCost(
    tx: FencedTx,
    jobId: string,
    cost: HighlightTranscribedPiece['cost'],
  ): Promise<void> {
    return this.writeSpeechCosts(tx, jobId, [{ ...cost, succeeded: true }]);
  }

  /**
   * Booked when the reply arrives, outside the unit's commit: the platform was billed whatever
   * becomes of the unit (a retry, a failed chunk, a lost lease).
   */
  recordSpeechCosts(jobId: string, rows: readonly HighlightSpeechCostRow[]): Promise<void> {
    return this.writeSpeechCosts(this.prisma, jobId, rows);
  }

  /** The pieces of this job the provider's content policy has refused. */
  async listBlockedPieceSeqs(jobId: string): Promise<Set<number>> {
    const prefix = `${HIGHLIGHT_STT_BLOCKED_COST_PREFIX}:${jobId}:`;
    const rows = await this.prisma.highlightProviderCost.findMany({
      where: { jobId, idempotencyKey: { startsWith: prefix } },
      select: { idempotencyKey: true },
    });
    return new Set(
      rows.map((row) => Number(row.idempotencyKey.slice(prefix.length).split(':')[0])),
    );
  }

  /** The platform's own cost of speech-to-text. Never a user charge. Once for each key. */
  private async writeSpeechCosts(
    tx: FencedTx,
    jobId: string,
    rows: readonly HighlightSpeechCostRow[],
  ): Promise<void> {
    // A Free job's speech counts against the Free daily cap. The worker role may read the job.
    const job = await tx.highlightJob.findUnique({
      where: { id: jobId },
      select: { planSlug: true },
    });
    await tx.highlightProviderCost.createMany({
      data: rows.map((cost) => ({
        idempotencyKey: cost.key,
        jobId,
        stage: HighlightStage.TRANSCRIBE,
        provider: cost.provider,
        model: cost.model,
        units: cost.seconds,
        inputTokens: cost.inputTokens ?? null,
        outputTokens: cost.outputTokens ?? null,
        costMicroUsd: cost.costMicroUsd === null ? null : BigInt(cost.costMicroUsd),
        latencyMs: cost.latencyMs,
        succeeded: cost.succeeded,
        estimated: cost.estimated ?? false,
        freeJob: isHighlightPlatformPaidPlan(job?.planSlug),
      })),
      skipDuplicates: true,
    });
  }

  /** Replaces the rows of one OBSERVE unit (`<unitKey>#...`). */
  async replaceObservations(
    tx: FencedTx,
    jobId: string,
    unitKey: string,
    rows: readonly HighlightObservationRow[],
  ): Promise<void> {
    await tx.highlightObservation.deleteMany({
      where: { jobId, unitKey: { startsWith: `${unitKey}#` } },
    });
    if (rows.length === 0) return;
    await tx.highlightObservation.createMany({ data: rows.map((row) => ({ ...row, jobId })) });
  }
}
