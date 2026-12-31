import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import {
  HighlightStage,
  HighlightTranscriptSource,
  HighlightTranscriptTiming,
  HighlightWorkUnitStatus,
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
    const rows = await this.prisma.orm.public.HighlightSignalBucket.where({ jobId })
      .where((bucket) => bucket.bucketIndex.gte(first ?? 0))
      .with((query) => last !== undefined && query.where((bucket) => bucket.bucketIndex.lte(last)))
      .select('data')
      .orderBy((bucket) => bucket.bucketIndex.asc())
      .all();
    return rows.map((row) => row.data);
  }

  /** The stored results of the finished SCAN units: they list the sweep sheets. */
  async listScanResults(jobId: string): Promise<unknown[]> {
    const rows = await this.prisma.orm.public.HighlightWorkUnit.where({
      jobId,
      stage: HighlightStage.SCAN,
      status: HighlightWorkUnitStatus.DONE,
    })
      .select('result')
      .all();
    return rows.map((row) => row.result);
  }

  async listSpeech(jobId: string, range: HighlightTimeRange): Promise<HighlightSegmentRow[]> {
    return this.prisma.orm.public.HighlightTranscriptSegment.where({ jobId })
      .where((segment) => and(segment.startMs.lt(range.endMs), segment.endMs.gt(range.startMs)))
      .select('seq', 'startMs', 'endMs', 'text', 'pauses', 'wordStops')
      .orderBy((segment) => segment.seq.asc())
      .limit(HIGHLIGHT_OBSERVE_MAX_SEGMENTS)
      .all();
  }

  /** The stored row that starts nearest before `startMs`, or after it. */
  findNeighbourSegment(
    tx: FencedTx,
    jobId: string,
    startMs: number,
    side: HighlightNeighbourSide,
  ): Promise<HighlightSegmentRow | null> {
    const isBefore = side === HighlightNeighbourSide.BEFORE;
    return tx.orm.public.HighlightTranscriptSegment.where({ jobId })
      .where((segment) => (isBefore ? segment.startMs.lt(startMs) : segment.startMs.gt(startMs)))
      .select('seq', 'startMs', 'endMs', 'text')
      .orderBy((segment) => (isBefore ? segment.startMs.desc() : segment.startMs.asc()))
      .first();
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
      pauses: segment.pauses ?? null,
      wordStops: segment.wordStops ?? null,
    };
    await tx.orm.public.HighlightTranscriptSegment.upsert({
      create: { jobId, seq: segment.seq, ...data },
      update: data,
      conflictOn: ['jobId', 'seq'],
    });
  }

  async setSegmentText(tx: FencedTx, jobId: string, seq: number, text: string): Promise<void> {
    await tx.orm.public.HighlightTranscriptSegment.where({ jobId, seq }).updateAndCount({ text });
  }

  async removeSegment(tx: FencedTx, jobId: string, seq: number): Promise<void> {
    await tx.orm.public.HighlightTranscriptSegment.where({ jobId, seq }).deleteAndCount();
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
    const rows = await this.prisma.orm.public.HighlightProviderCost.where({ jobId })
      .where((cost) => cost.idempotencyKey.like(`${prefix}%`))
      .select('idempotencyKey')
      .all();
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
    const job = await tx.orm.public.HighlightJob.where({ id: jobId }).select('planSlug').first();
    await tx.orm.public.HighlightProviderCost.createAndCount(
      rows.map((cost) => ({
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
      { onConflict: 'skip' },
    );
  }

  /** Replaces the rows of one OBSERVE unit (`<unitKey>#...`). */
  async replaceObservations(
    tx: FencedTx,
    jobId: string,
    unitKey: string,
    rows: readonly HighlightObservationRow[],
  ): Promise<void> {
    await tx.orm.public.HighlightObservation.where({ jobId })
      .where((observation) => observation.unitKey.like(`${`${unitKey}#`}%`))
      .deleteAndCount();
    if (rows.length === 0) return;
    await tx.orm.public.HighlightObservation.createAndCount(rows.map((row) => ({ ...row, jobId })));
  }
}
