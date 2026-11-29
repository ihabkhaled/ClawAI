import { Injectable, Logger } from '@nestjs/common';
import { HighlightStage } from '@claw/shared-types';

import { HighlightWorkUnitStatus } from '../../../../generated/prisma';
import { readHighlightSignals } from '../../analysis/utilities/highlight-signal-read.utility';
import { HIGHLIGHT_SIGNAL_BUCKET_SECONDS } from '../../contracts/constants/highlight-engine.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type {
  FencedTx,
  StageContext,
  UnitOutcome,
} from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_JUDGE_MAX_SPEECH_LINES } from '../constants/highlight-judge.constants';
import { HighlightSelectionRepository } from '../repositories/highlight-selection.repository';
import {
  highlightJudgeResultSchema,
  highlightSelectResultSchema,
} from '../schemas/highlight-selection-unit.schema';
import type { HighlightJurorVote, HighlightTimeline } from '../types/highlight-selection.types';
import { buildHighlightTimeline } from '../utilities/highlight-boundary.utility';
import {
  highlightAllowedCategories,
  toHighlightStoredCandidate,
} from '../utilities/highlight-candidate-row.utility';
import { pickHighlightClips } from '../utilities/highlight-diversity.utility';
import { highlightJudgePosition } from '../utilities/highlight-judge-plan.utility';
import { scoreHighlightCandidates } from '../utilities/highlight-ranking.utility';
import {
  toHighlightCandidateVerdict,
  toHighlightSelectedClip,
} from '../utilities/highlight-selected-clip.utility';

/**
 * The last JUDGE unit: the panel's votes become the clip list. Ranking is code, never a model.
 * Each chosen clip is created with template text, so a clip never lacks a title, description or
 * tags even when COPY cannot replace them. Fewer clips than asked is a normal result.
 */
@Injectable()
export class HighlightSelectManager {
  private readonly logger = new Logger(HighlightSelectManager.name);

  constructor(private readonly repository: HighlightSelectionRepository) {}

  async select(ctx: StageContext): Promise<UnitOutcome> {
    const { job } = ctx;
    const candidates = (await this.repository.listCandidates(job.id)).map(
      toHighlightStoredCandidate,
    );
    const scored = scoreHighlightCandidates({
      candidates,
      votes: await this.votes(job.id),
      minJudges: ctx.policy.minJudgeModels,
      minMs: job.clipMinMs,
      maxMs: job.clipMaxMs,
      timeline: await this.timeline(ctx),
      allowed: highlightAllowedCategories(job.categories),
    });
    const pick = pickHighlightClips({
      eligible: scored.filter((item) => item.dropReason === null),
      clipCount: job.clipCount,
      durationMs: job.durationMs,
    });
    const context = {
      language: job.outputLanguage,
      sourceTitle: job.title,
      brief: job.contextBrief,
    };
    const revision = job.contextBrief?.revision ?? null;
    this.logger.log(
      `selected jobId=${job.id} clips=${String(pick.chosen.length)}/${String(job.clipCount)} candidates=${String(candidates.length)}`,
    );
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: {
        clips: pick.chosen.map((item, index) => toHighlightSelectedClip(item, index + 1, context)),
        verdicts: scored.map((item) => toHighlightCandidateVerdict(item, pick, revision)),
      },
    };
  }

  /** Clips are created once: a job that already has any keeps them, edited text included. */
  async persist(tx: FencedTx, ctx: StageContext, stored: unknown): Promise<void> {
    const { clips, verdicts } = highlightSelectResultSchema.parse(stored);
    if ((await this.repository.countClips(tx, ctx.job.id)) > 0) return;
    for (const verdict of verdicts) {
      await this.repository.saveVerdict(tx, ctx.job.id, verdict);
    }
    for (const clip of clips) {
      await this.repository.createClip(tx, ctx.job.id, ctx.job.outputLanguage, clip);
    }
  }

  /** The votes of every finished judge unit, each under the pick that cast it. */
  private async votes(jobId: string): Promise<HighlightJurorVote[]> {
    const units = await this.repository.listStageUnits(jobId, HighlightStage.JUDGE);
    return units.flatMap((unit) => {
      const position = highlightJudgePosition(unit.unitKey);
      const parsed = highlightJudgeResultSchema.safeParse(unit.result);
      const counted = unit.status === HighlightWorkUnitStatus.DONE && parsed.success;
      return counted && position !== null
        ? parsed.data.votes.map((vote) => ({ ...vote, position }))
        : [];
    });
  }

  private async timeline(ctx: StageContext): Promise<HighlightTimeline> {
    const lastBucket = Math.floor(ctx.job.durationMs / (HIGHLIGHT_SIGNAL_BUCKET_SECONDS * 1_000));
    return buildHighlightTimeline({
      durationMs: ctx.job.durationMs,
      signals: readHighlightSignals(
        await this.repository.listSignalData(ctx.job.id, 0, lastBucket),
      ),
      speech: await this.repository.listSpeech(
        ctx.job.id,
        { startMs: 0, endMs: ctx.job.durationMs },
        HIGHLIGHT_JUDGE_MAX_SPEECH_LINES,
      ),
    });
  }
}
