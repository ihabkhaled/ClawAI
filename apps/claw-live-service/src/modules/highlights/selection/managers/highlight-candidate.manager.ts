import { Injectable, Logger } from '@nestjs/common';

import { HighlightStage, HighlightWorkUnitStatus } from '../../../../generated/prisma';
import { readHighlightSignals } from '../../analysis/utilities/highlight-signal-read.utility';
import { HIGHLIGHT_SIGNAL_BUCKET_SECONDS } from '../../contracts/constants/highlight-engine.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type {
  FencedTx,
  StageContext,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_CANDIDATE_MAX_OBSERVATIONS,
  HIGHLIGHT_CANDIDATE_MAX_SPEECH_LINES,
} from '../constants/highlight-candidate.constants';
import { HighlightSelectionRepository } from '../repositories/highlight-selection.repository';
import {
  highlightMergeResultSchema,
  highlightWindowInputSchema,
  highlightWindowResultSchema,
} from '../schemas/highlight-selection-unit.schema';
import type {
  HighlightProposal,
  HighlightSpan,
  HighlightTimeline,
} from '../types/highlight-selection.types';
import { buildHighlightTimeline } from '../utilities/highlight-boundary.utility';
import { mergeHighlightProposals } from '../utilities/highlight-candidate-merge.utility';
import {
  highlightAllowedCategories,
  toHighlightCandidateData,
} from '../utilities/highlight-candidate-row.utility';
import {
  planHighlightWindow,
  proposeHighlightWindow,
} from '../utilities/highlight-candidate-window.utility';

/**
 * The work of CANDIDATES: each window proposes the moments that peak in it from what SCAN,
 * TRANSCRIBE and OBSERVE stored, and the merge keeps the shortlist. No model is called, so
 * nothing is spent.
 */
@Injectable()
export class HighlightCandidateManager {
  private readonly logger = new Logger(HighlightCandidateManager.name);

  constructor(private readonly repository: HighlightSelectionRepository) {}

  async window(ctx: StageContext, unit: WorkUnit): Promise<UnitOutcome> {
    const { window: index } = highlightWindowInputSchema.parse(unit.input);
    const window = planHighlightWindow(ctx.job.durationMs, index);
    const range = { startMs: window.readFromMs, endMs: window.readToMs };
    const proposals = proposeHighlightWindow({
      window,
      rows: await this.repository.listObservations(
        ctx.job.id,
        range,
        HIGHLIGHT_CANDIDATE_MAX_OBSERVATIONS,
      ),
      timeline: await this.timeline(ctx, range),
      minMs: ctx.job.clipMinMs,
      maxMs: ctx.job.clipMaxMs,
      categories: highlightAllowedCategories(ctx.job.categories),
    });
    return { kind: HighlightUnitOutcomeKind.DONE, result: { proposals } };
  }

  async merge(ctx: StageContext): Promise<UnitOutcome> {
    const windows = await this.windowResults(ctx.job.id);
    const candidates = mergeHighlightProposals(windows, ctx.job.clipCount, ctx.policy);
    this.logger.log(
      `shortlist jobId=${ctx.job.id} candidates=${String(candidates.length)} windows=${String(windows.length)}`,
    );
    return { kind: HighlightUnitOutcomeKind.DONE, result: { candidates } };
  }

  /** Stores the shortlist in the transaction that finishes the merge unit. */
  async persistMerge(tx: FencedTx, ctx: StageContext, stored: unknown): Promise<void> {
    const { candidates } = highlightMergeResultSchema.parse(stored);
    const revision = ctx.job.contextBrief?.revision ?? null;
    await this.repository.createCandidates(
      tx,
      candidates.map((proposal, index) =>
        toHighlightCandidateData(ctx.job.id, proposal, index, revision),
      ),
    );
  }

  private async windowResults(jobId: string): Promise<HighlightProposal[][]> {
    const units = await this.repository.listStageUnits(jobId, HighlightStage.CANDIDATES);
    return units
      .filter((unit) => unit.status === HighlightWorkUnitStatus.DONE)
      .flatMap((unit) => {
        const parsed = highlightWindowResultSchema.safeParse(unit.result);
        return parsed.success ? [parsed.data.proposals] : [];
      });
  }

  private async timeline(ctx: StageContext, range: HighlightSpan): Promise<HighlightTimeline> {
    const bucketMs = HIGHLIGHT_SIGNAL_BUCKET_SECONDS * 1_000;
    const signals = await this.repository.listSignalData(
      ctx.job.id,
      Math.floor(range.startMs / bucketMs),
      Math.floor(range.endMs / bucketMs),
    );
    return buildHighlightTimeline({
      durationMs: ctx.job.durationMs,
      signals: readHighlightSignals(signals),
      speech: await this.repository.listSpeech(
        ctx.job.id,
        range,
        HIGHLIGHT_CANDIDATE_MAX_SPEECH_LINES,
      ),
    });
  }
}
