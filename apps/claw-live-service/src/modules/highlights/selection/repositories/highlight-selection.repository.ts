import { Injectable } from '@nestjs/common';

import {
  HighlightCandidateStatus,
  HighlightClipStatus,
  HighlightStage,
  HighlightWorkUnitStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightSpeechSegment } from '../../contracts/types/highlight-speech.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_CANDIDATE_ROW_SELECT,
  HIGHLIGHT_SPEECH_SELECT,
} from '../constants/highlight-selection-query.constants';
import type {
  HighlightCandidateRow,
  HighlightCandidateVerdict,
  HighlightJudgeVote,
  HighlightObservedRow,
  HighlightSelectedClip,
  HighlightSpan,
  HighlightStageUnitRow,
} from '../types/highlight-selection.types';

/**
 * What CANDIDATES and JUDGE read and write. A write takes the engine's fenced transaction and is
 * safe to run again; nothing here ever deletes a candidate or a clip, or changes a clip's text.
 */
@Injectable()
export class HighlightSelectionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The observation rows that touch the range, in time order. */
  listObservations(
    jobId: string,
    range: HighlightSpan,
    take: number,
  ): Promise<HighlightObservedRow[]> {
    return this.prisma.highlightObservation.findMany({
      where: { jobId, startMs: { lt: range.endMs }, endMs: { gte: range.startMs } },
      orderBy: [{ startMs: 'asc' }, { unitKey: 'asc' }, { modelKey: 'asc' }],
      take,
      select: { modelKey: true, events: true },
    });
  }

  /** The stored Json of the signal buckets from `first` to `last`. */
  async listSignalData(jobId: string, first: number, last: number): Promise<unknown[]> {
    const rows = await this.prisma.highlightSignalBucket.findMany({
      where: { jobId, bucketIndex: { gte: first, lte: last } },
      orderBy: { bucketIndex: 'asc' },
      select: { data: true },
    });
    return rows.map((row) => row.data);
  }

  /** The transcript chunks that touch the range, each with the pauses measured in it. */
  listSpeech(jobId: string, range: HighlightSpan, take: number): Promise<HighlightSpeechSegment[]> {
    return this.prisma.highlightTranscriptSegment.findMany({
      where: { jobId, startMs: { lt: range.endMs }, endMs: { gt: range.startMs } },
      orderBy: { seq: 'asc' },
      take,
      select: HIGHLIGHT_SPEECH_SELECT,
    });
  }

  listStageUnits(jobId: string, stage: HighlightStage): Promise<HighlightStageUnitRow[]> {
    return this.prisma.highlightWorkUnit.findMany({
      where: { jobId, stage },
      orderBy: [{ phase: 'asc' }, { createdAt: 'asc' }, { unitKey: 'asc' }],
      select: { unitKey: true, phase: true, status: true, result: true },
    });
  }

  /** The results of the finished SCAN units: they list the sweep sheets. */
  async listScanResults(jobId: string): Promise<unknown[]> {
    const rows = await this.prisma.highlightWorkUnit.findMany({
      where: { jobId, stage: HighlightStage.SCAN, status: HighlightWorkUnitStatus.DONE },
      select: { result: true },
    });
    return rows.map((row) => row.result);
  }

  listCandidates(jobId: string): Promise<HighlightCandidateRow[]> {
    return this.prisma.highlightCandidate.findMany({
      where: { jobId },
      orderBy: { candidateKey: 'asc' },
      select: HIGHLIGHT_CANDIDATE_ROW_SELECT,
    });
  }

  async createCandidates(
    tx: FencedTx,
    rows: Prisma.HighlightCandidateCreateManyInput[],
  ): Promise<void> {
    if (rows.length > 0) {
      await tx.highlightCandidate.createMany({ data: rows, skipDuplicates: true });
    }
  }

  /** One judge's opinion of one candidate; running the unit again writes the same row. */
  async saveVote(
    tx: FencedTx,
    position: number,
    vote: HighlightJudgeVote,
    data: { score: number; details: Prisma.InputJsonValue },
  ): Promise<void> {
    const values = {
      score: data.score,
      category: vote.category,
      comment: vote.why === '' ? null : vote.why,
      details: data.details,
    };
    const key = { candidateId: vote.candidateId, modelPosition: position };
    await tx.highlightVote.upsert({
      where: { candidateId_modelPosition: key },
      create: { ...key, ...values },
      update: values,
    });
  }

  countClips(tx: FencedTx, jobId: string): Promise<number> {
    return tx.highlightClip.count({ where: { jobId } });
  }

  async saveVerdict(
    tx: FencedTx,
    jobId: string,
    verdict: HighlightCandidateVerdict,
  ): Promise<void> {
    const { candidateId, details, rank, ...fields } = verdict;
    await tx.highlightCandidate.updateMany({
      where: { id: candidateId, jobId },
      data: {
        ...fields,
        rank,
        status:
          rank === null ? HighlightCandidateStatus.REJECTED : HighlightCandidateStatus.SELECTED,
        details,
      },
    });
  }

  async createClip(
    tx: FencedTx,
    jobId: string,
    language: string,
    clip: HighlightSelectedClip,
  ): Promise<void> {
    await tx.highlightClip.create({
      data: { ...clip, jobId, language, status: HighlightClipStatus.PENDING },
    });
  }
}
