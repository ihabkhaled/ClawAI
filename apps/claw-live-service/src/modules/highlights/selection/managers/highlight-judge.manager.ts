import { Injectable, Logger } from '@nestjs/common';
import type { InputJsonValue } from '../../contracts/types/highlight-json.types';
import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HighlightWorkUnitStatus } from '../../../../generated/prisma';
import { highlightVoteDetailsSchema } from '../../contracts/schemas/highlight-candidate.schema';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightJobPick } from '../../contracts/types/highlight-job.types';
import type { HighlightModelResult } from '../../contracts/types/highlight-model.types';
import type {
  FencedTx,
  StageContext,
  UnitFailOutcome,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { highlightSentenceLines } from '../../contracts/utilities/highlight-sentence.utility';
import { highlightModelRequestId } from '../../contracts/utilities/highlight-charge-key.utility';
import {
  HIGHLIGHT_JUDGE_MAX_OBSERVATIONS,
  HIGHLIGHT_JUDGE_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_JUDGE_MAX_SPEECH_LINES,
} from '../constants/highlight-judge.constants';
import { HIGHLIGHT_JUDGE_SYSTEM_PROMPT } from '../constants/highlight-judge-prompt.constants';
import { HighlightSelectionRepository } from '../repositories/highlight-selection.repository';
import {
  highlightJudgeInputSchema,
  highlightJudgeResultSchema,
} from '../schemas/highlight-selection-unit.schema';
import { HighlightSelectionPortsService } from '../services/highlight-selection-ports.service';
import type {
  HighlightJudgeEnvelope,
  HighlightJudgeImage,
  HighlightJudgeReplyContext,
  HighlightStoredCandidate,
} from '../types/highlight-selection.types';
import {
  highlightAllowedCategories,
  toHighlightStoredCandidate,
} from '../utilities/highlight-candidate-row.utility';
import { highlightQuorum } from '../utilities/highlight-judge-plan.utility';
import { buildHighlightJudgePrompt } from '../utilities/highlight-judge-prompt.utility';
import {
  highlightJudgeReplySchema,
  toHighlightJudgeVotes,
} from '../utilities/highlight-judge-reply.utility';
import { highlightVoteQuality } from '../utilities/highlight-juror-score.utility';
import { HighlightJudgeImageManager } from './highlight-judge-image.manager';

/**
 * One JUDGE unit: one pick scores one batch of at most 8 candidates, blind (it sees no other
 * judge's score). Exactly one picked call per attempt, to exactly the user's model; the gateway
 * records it under the unit's request id, so a retried unit never pays twice for an answer.
 *
 * Money: the call stays inside the size the estimate assumed, an unreadable or refused reply is not
 * asked for again by the engine, and a pick that can no longer finish enough of its batches is not
 * called at all.
 */
@Injectable()
export class HighlightJudgeManager {
  private readonly logger = new Logger(HighlightJudgeManager.name);

  constructor(
    private readonly repository: HighlightSelectionRepository,
    private readonly ports: HighlightSelectionPortsService,
    private readonly images: HighlightJudgeImageManager,
  ) {}

  async run(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const input = highlightJudgeInputSchema.parse(unit.input);
    const pick = ctx.job.picks.find((item) => item.position === input.position);
    if (pick === undefined) return this.failed(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    if (!(await this.stillCounts(ctx, pick.position))) {
      return this.failed(HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM);
    }
    const batch = await this.batch(ctx.job.id, input.candidateKeys);
    if (batch.size === 0) return this.failed(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    const candidates = [...batch.values()];
    const images = pick.supportsVision ? await this.images.load(ctx.job.id, candidates) : [];
    const allowed = highlightAllowedCategories(ctx.job.categories);
    const result = await this.ask(ctx, unit, pick, candidates, images, signal);
    return this.outcome(result, pick, {
      batch,
      allowed,
      language: ctx.job.outputLanguage,
      imaged: new Set(images.map((image) => image.candidateKey)),
    });
  }

  /** This judge's votes, in the transaction that finishes the unit. */
  async persist(tx: FencedTx, stored: unknown): Promise<void> {
    const { position, votes, answeredBy } = highlightJudgeResultSchema.parse(stored);
    for (const vote of votes) {
      const details = highlightVoteDetailsSchema.safeParse({
        ...vote,
        ...(answeredBy === undefined ? {} : { answeredBy }),
        betterEndMs:
          vote.betterStartMs !== null &&
          vote.betterEndMs !== null &&
          vote.betterEndMs <= vote.betterStartMs
            ? null
            : vote.betterEndMs,
      });
      await this.repository.saveVote(tx, position, vote, {
        score: Math.round(highlightVoteQuality(vote) * 10),
        details: (details.success ? details.data : {}) as InputJsonValue,
      });
    }
  }

  /**
   * False when asking this pick could not help any more: it can no longer finish enough of its own
   * batches, or too few picks can for the job to be judged at all.
   */
  private async stillCounts(ctx: StageContext, position: number): Promise<boolean> {
    const units = await this.repository.listStageUnits(ctx.job.id, HighlightStage.JUDGE);
    const quorum = highlightQuorum(
      units.map((unit) => ({
        unitKey: unit.unitKey,
        failed: unit.status === HighlightWorkUnitStatus.FAILED,
        result: null,
      })),
    );
    return quorum.viable.includes(position) && quorum.viable.length >= ctx.policy.minJudgeModels;
  }

  /** The batch's candidates by key, in the batch's own order. */
  private async batch(
    jobId: string,
    keys: readonly string[],
  ): Promise<ReadonlyMap<string, HighlightStoredCandidate>> {
    const rows = await this.repository.listCandidates(jobId);
    const byKey = new Map(rows.map((row) => [row.candidateKey, toHighlightStoredCandidate(row)]));
    return new Map(
      keys.flatMap((key) => {
        const candidate = byKey.get(key);
        return candidate === undefined ? [] : [[key, candidate] as const];
      }),
    );
  }

  private async ask(
    ctx: StageContext,
    unit: WorkUnit,
    pick: HighlightJobPick,
    candidates: readonly HighlightStoredCandidate[],
    images: readonly HighlightJudgeImage[],
    signal: AbortSignal,
  ): Promise<HighlightModelResult<HighlightJudgeEnvelope>> {
    const { job } = ctx;
    const whole = { startMs: 0, endMs: job.durationMs };
    const user = buildHighlightJudgePrompt({
      candidates,
      material: {
        speech: highlightSentenceLines(
          await this.repository.listSpeech(job.id, whole, HIGHLIGHT_JUDGE_MAX_SPEECH_LINES),
        ),
        rows: await this.repository.listObservations(
          job.id,
          whole,
          HIGHLIGHT_JUDGE_MAX_OBSERVATIONS,
        ),
      },
      allowed: highlightAllowedCategories(job.categories),
      language: job.outputLanguage,
      brief: job.contextBrief,
      userNote: job.userNote,
      images,
      durationMs: job.durationMs,
    });
    return this.ports.models.invokePicked({
      requestId: highlightModelRequestId(job.id, unit.unitKey, pick.position),
      jobId: job.id,
      userId: job.userId,
      stage: HighlightStage.JUDGE,
      position: pick.position,
      provider: pick.provider,
      model: pick.model,
      prompt: { system: HIGHLIGHT_JUDGE_SYSTEM_PROMPT, user },
      images: images.map(({ base64 }) => ({ base64 })),
      schema: highlightJudgeReplySchema(candidates.map((candidate) => candidate.candidateKey)),
      maxOutputTokens: HIGHLIGHT_JUDGE_MAX_OUTPUT_TOKENS,
      signal,
    });
  }

  private outcome(
    result: HighlightModelResult<HighlightJudgeEnvelope>,
    pick: HighlightJobPick,
    context: HighlightJudgeReplyContext,
  ): UnitOutcome {
    const { position } = pick;
    switch (result.kind) {
      case HighlightModelResultKind.PAUSED: {
        return { kind: HighlightUnitOutcomeKind.PAUSE, reason: result.reason };
      }
      case HighlightModelResultKind.TRANSIENT: {
        return { kind: HighlightUnitOutcomeKind.RETRY, errorCode: result.errorCode };
      }
      // The gateway already asked once more (invalid), or the pick may not be used (refused).
      case HighlightModelResultKind.INVALID_REPLY:
      case HighlightModelResultKind.REFUSED: {
        return this.failed(result.errorCode);
      }
      case HighlightModelResultKind.OK: {
        const votes = toHighlightJudgeVotes(result.value.scores, context);
        if (votes.length === 0) {
          return this.failed(HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID);
        }
        if (result.value.injectionSuspected) {
          this.logger.warn(
            `a judge reported instructions in the video material pick=${String(position)}`,
          );
        }
        // A replacement answered for the pick (ADR-255): the vote says which model gave it.
        const replaced = result.provider !== pick.provider || result.model !== pick.model;
        return {
          kind: HighlightUnitOutcomeKind.DONE,
          result: {
            position,
            votes,
            injectionSuspected: result.value.injectionSuspected,
            ...(replaced ? { answeredBy: { provider: result.provider, model: result.model } } : {}),
          },
          degraded: replaced || votes.length < context.batch.size,
        };
      }
    }
  }

  private failed(errorCode: HighlightErrorCode): UnitFailOutcome {
    return { kind: HighlightUnitOutcomeKind.FAIL, errorCode };
  }
}
