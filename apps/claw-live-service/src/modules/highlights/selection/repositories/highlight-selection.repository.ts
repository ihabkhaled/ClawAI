import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import {
  type HighlightCandidateCreateInput,
  HighlightCandidateStatus,
  HighlightClipStatus,
  HighlightStage,
  HighlightWorkUnitStatus,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightSpeechSegment } from '../../contracts/types/highlight-speech.types';
import type { InputJsonValue } from '../../contracts/types/highlight-json.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_CANDIDATE_ROW_FIELDS,
  HIGHLIGHT_SPEECH_FIELDS,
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
  async listObservations(
    jobId: string,
    range: HighlightSpan,
    take: number,
  ): Promise<HighlightObservedRow[]> {
    return this.prisma.orm.public.HighlightObservation.where({ jobId })
      .where((observation) =>
        and(observation.startMs.lt(range.endMs), observation.endMs.gte(range.startMs)),
      )
      .select('modelKey', 'events')
      .orderBy([
        (observation) => observation.startMs.asc(),
        (observation) => observation.unitKey.asc(),
        (observation) => observation.modelKey.asc(),
      ])
      .limit(take)
      .all();
  }

  /** The stored Json of the signal buckets from `first` to `last`. */
  async listSignalData(jobId: string, first: number, last: number): Promise<unknown[]> {
    const rows = await this.prisma.orm.public.HighlightSignalBucket.where({ jobId })
      .where((bucket) => and(bucket.bucketIndex.gte(first), bucket.bucketIndex.lte(last)))
      .select('data')
      .orderBy((bucket) => bucket.bucketIndex.asc())
      .all();
    return rows.map((row) => row.data);
  }

  /** The transcript chunks that touch the range, each with the pauses measured in it. */
  async listSpeech(
    jobId: string,
    range: HighlightSpan,
    take: number,
  ): Promise<HighlightSpeechSegment[]> {
    return this.prisma.orm.public.HighlightTranscriptSegment.where({ jobId })
      .where((segment) => and(segment.startMs.lt(range.endMs), segment.endMs.gt(range.startMs)))
      .select(...HIGHLIGHT_SPEECH_FIELDS)
      .orderBy((segment) => segment.seq.asc())
      .limit(take)
      .all();
  }

  async listStageUnits(jobId: string, stage: HighlightStage): Promise<HighlightStageUnitRow[]> {
    return this.prisma.orm.public.HighlightWorkUnit.where({ jobId, stage })
      .select('unitKey', 'phase', 'status', 'result')
      .orderBy([
        (unit) => unit.phase.asc(),
        (unit) => unit.createdAt.asc(),
        (unit) => unit.unitKey.asc(),
      ])
      .all();
  }

  /** The results of the finished SCAN units: they list the sweep sheets. */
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

  async listCandidates(jobId: string): Promise<HighlightCandidateRow[]> {
    return this.prisma.orm.public.HighlightCandidate.where({ jobId })
      .select(...HIGHLIGHT_CANDIDATE_ROW_FIELDS)
      .orderBy((candidate) => candidate.candidateKey.asc())
      .all();
  }

  async createCandidates(tx: FencedTx, rows: HighlightCandidateCreateInput[]): Promise<void> {
    if (rows.length > 0) {
      await tx.orm.public.HighlightCandidate.createAndCount(rows, { onConflict: 'skip' });
    }
  }

  /** One judge's opinion of one candidate; running the unit again writes the same row. */
  async saveVote(
    tx: FencedTx,
    position: number,
    vote: HighlightJudgeVote,
    data: { score: number; details: InputJsonValue },
  ): Promise<void> {
    const values = {
      score: data.score,
      category: vote.category,
      comment: vote.why === '' ? null : vote.why,
      details: data.details,
    };
    const key = { candidateId: vote.candidateId, modelPosition: position };
    await tx.orm.public.HighlightVote.upsert({
      create: { ...key, ...values },
      update: values,
      conflictOn: ['candidateId', 'modelPosition'],
    });
  }

  countClips(tx: FencedTx, jobId: string): Promise<number> {
    return tx.orm.public.HighlightClip.where({ jobId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async saveVerdict(
    tx: FencedTx,
    jobId: string,
    verdict: HighlightCandidateVerdict,
  ): Promise<void> {
    const { candidateId, details, rank, ...fields } = verdict;
    await tx.orm.public.HighlightCandidate.where({ id: candidateId, jobId }).updateAndCount({
      ...fields,
      rank,
      status: rank === null ? HighlightCandidateStatus.REJECTED : HighlightCandidateStatus.SELECTED,
      details,
    });
  }

  async createClip(
    tx: FencedTx,
    jobId: string,
    language: string,
    clip: HighlightSelectedClip,
  ): Promise<void> {
    await tx.orm.public.HighlightClip.create({
      ...clip,
      jobId,
      language,
      status: HighlightClipStatus.PENDING,
    });
  }
}
