import { Injectable, Logger } from '@nestjs/common';
import { HighlightCategory, HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_MAX_UNIT_ATTEMPTS } from '../../contracts/constants/highlight-engine.constants';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightJobPick } from '../../contracts/types/highlight-job.types';
import type { HighlightModelResult } from '../../contracts/types/highlight-model.types';
import type {
  FencedTx,
  StageContext,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { highlightSentenceLines } from '../../contracts/utilities/highlight-sentence.utility';
import { highlightModelRequestId } from '../../contracts/utilities/highlight-charge-key.utility';
import { highlightUnitAttemptLimit } from '../../contracts/utilities/highlight-attempt-limit.utility';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HighlightSelectionRepository } from '../../selection/repositories/highlight-selection.repository';
import {
  HIGHLIGHT_COPY_CALL_ATTEMPTS,
  HIGHLIGHT_COPY_GONE_NOTE,
  HIGHLIGHT_COPY_LEAD_POSITION,
  HIGHLIGHT_COPY_MAX_OBSERVATIONS,
  HIGHLIGHT_COPY_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_COPY_MAX_SPEECH_LINES,
} from '../constants/highlight-copy.constants';
import { HIGHLIGHT_COPY_SYSTEM_PROMPT } from '../constants/highlight-copy-prompt.constants';
import { HIGHLIGHT_COPY_GONE_CLIP_STATUSES } from '../constants/highlight-copy-query.constants';
import { HighlightCopyRepository } from '../repositories/highlight-copy.repository';
import { highlightClipSheetSchema } from '../schemas/highlight-clip-research.schema';
import {
  highlightCopyInputSchema,
  highlightCopyResultSchema,
} from '../schemas/highlight-copy.schema';
import { HighlightCopyPortsService } from '../services/highlight-copy-ports.service';
import type {
  HighlightClipCopy,
  HighlightClipSheet,
  HighlightCopyClip,
  HighlightCopyEnvelope,
} from '../types/highlight-copy.types';
import { buildHighlightCopyPrompt } from '../utilities/highlight-copy-prompt.utility';
import {
  highlightCopyReplySchema,
  toHighlightClipCopy,
} from '../utilities/highlight-copy-reply.utility';

/**
 * One clip's title, description and tags, written by the lead pick in the job's output language.
 * The clip already has template text, so every failure ends the unit with that text kept: an
 * unreadable or refused reply at once, an unreachable model after the engine's outage window
 * (ADR-250). Only a wallet or cap pause stops the job. Text the user edited is never replaced.
 */
@Injectable()
export class HighlightCopyManager {
  private readonly logger = new Logger(HighlightCopyManager.name);

  constructor(
    private readonly repository: HighlightCopyRepository,
    private readonly material: HighlightSelectionRepository,
    private readonly ports: HighlightCopyPortsService,
  ) {}

  async run(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const { clipId, sheet } = highlightCopyInputSchema.parse(unit.input);
    const clip = await this.repository.findClip(ctx.job.id, clipId);
    // Nothing to write: the clip is gone, or its text is the user's now. Nothing is spent.
    if (clip === null || clip.editedByUser || this.isGone(clip)) {
      return this.keep(clipId, false);
    }
    const pick = ctx.job.picks.find((item) => item.position === HIGHLIGHT_COPY_LEAD_POSITION);
    if (pick === undefined) return this.keep(clipId, true);
    const lastAttempt = unit.attempts >= HIGHLIGHT_COPY_CALL_ATTEMPTS;
    try {
      const result = await this.ask(ctx, unit, pick, clip, signal, this.readSheet(sheet));
      // A replacement of the pick wrote it (ADR-255): the stage says a fallback was used.
      const replaced =
        result.kind === HighlightModelResultKind.OK &&
        (result.provider !== pick.provider || result.model !== pick.model);
      return this.outcome(result, clip.id, this.isLastTry(unit, result, lastAttempt), replaced);
    } catch (error: unknown) {
      if (error instanceof HighlightLeaseLostError || signal.aborted || !lastAttempt) throw error;
      this.logger.warn(`${HIGHLIGHT_COPY_GONE_NOTE} jobId=${ctx.job.id} clipId=${clip.id}`);
      return this.keep(clip.id, true);
    }
  }

  /** Replaces the template text, in the transaction that finishes the unit. */
  async persist(tx: FencedTx, ctx: StageContext, stored: unknown): Promise<void> {
    const { clipId, copy } = highlightCopyResultSchema.parse(stored);
    if (copy === null) return;
    await this.repository.saveCopy(tx, ctx.job.id, clipId, copy, ctx.job.outputLanguage);
  }

  /**
   * A pick that could not be reached is waited for with the engine's longer window (ADR-250); the
   * template text stays only after it. Any other transient answer keeps its two tries.
   */
  private isLastTry(
    unit: WorkUnit,
    result: HighlightModelResult<HighlightCopyEnvelope>,
    lastAttempt: boolean,
  ): boolean {
    if (result.kind !== HighlightModelResultKind.TRANSIENT) return lastAttempt;
    const limit = highlightUnitAttemptLimit(result.errorCode);
    return limit > HIGHLIGHT_MAX_UNIT_ATTEMPTS ? unit.attempts >= limit : lastAttempt;
  }

  private isGone(clip: HighlightCopyClip): boolean {
    return (HIGHLIGHT_COPY_GONE_CLIP_STATUSES as readonly string[]).includes(clip.status);
  }

  private async ask(
    ctx: StageContext,
    unit: WorkUnit,
    pick: HighlightJobPick,
    clip: HighlightCopyClip,
    signal: AbortSignal,
    sheet: HighlightClipSheet | null,
  ): Promise<HighlightModelResult<HighlightCopyEnvelope>> {
    const { job } = ctx;
    const range = { startMs: clip.startMs, endMs: clip.endMs };
    const user = buildHighlightCopyPrompt({
      language: job.outputLanguage,
      category: toEnumMember(HighlightCategory, clip.category) ?? HighlightCategory.BEST_SCENE,
      ...range,
      sourceTitle: job.title,
      userNote: job.userNote,
      styleInstructions: job.styleInstructions,
      reason: this.reasonOf(clip),
      material: {
        speech: highlightSentenceLines(
          await this.material.listSpeech(job.id, range, HIGHLIGHT_COPY_MAX_SPEECH_LINES),
        ),
        rows: await this.material.listObservations(job.id, range, HIGHLIGHT_COPY_MAX_OBSERVATIONS),
      },
      brief: job.contextBrief,
      sheet,
    });
    return this.ports.models.invokePicked({
      requestId: highlightModelRequestId(job.id, unit.unitKey, pick.position),
      jobId: job.id,
      userId: job.userId,
      stage: HighlightStage.COPY,
      position: pick.position,
      provider: pick.provider,
      model: pick.model,
      prompt: { system: HIGHLIGHT_COPY_SYSTEM_PROMPT, user },
      images: [],
      schema: highlightCopyReplySchema(job.outputLanguage, Boolean(job.styleInstructions)),
      maxOutputTokens: HIGHLIGHT_COPY_MAX_OUTPUT_TOKENS,
      signal,
    });
  }

  /** The sheet of the clip's research, read through its schema; one that does not pass is no sheet. */
  private readSheet(stored: unknown): HighlightClipSheet | null {
    const sheet = highlightClipSheetSchema.nullable().safeParse(stored ?? null);
    return sheet.success ? sheet.data : null;
  }

  /** The clip explanation's reason, else what was observed. */
  private reasonOf(clip: HighlightCopyClip): string {
    const stored = clip.explanation;
    const reason =
      typeof stored === 'object' && stored !== null && 'reason' in stored ? stored.reason : null;
    return typeof reason === 'string' && reason !== '' ? reason : clip.candidate.reason;
  }

  private outcome(
    result: HighlightModelResult<HighlightCopyEnvelope>,
    clipId: string,
    lastAttempt: boolean,
    replaced: boolean,
  ): UnitOutcome {
    switch (result.kind) {
      case HighlightModelResultKind.PAUSED: {
        return { kind: HighlightUnitOutcomeKind.PAUSE, reason: result.reason };
      }
      case HighlightModelResultKind.TRANSIENT: {
        return lastAttempt
          ? this.keep(clipId, true)
          : { kind: HighlightUnitOutcomeKind.RETRY, errorCode: result.errorCode };
      }
      case HighlightModelResultKind.INVALID_REPLY:
      case HighlightModelResultKind.REFUSED: {
        return this.keep(clipId, true);
      }
      case HighlightModelResultKind.OK: {
        const copy = toHighlightClipCopy(result.value);
        return copy.title === '' ? this.keep(clipId, true) : this.done(clipId, copy, replaced);
      }
    }
  }

  private done(clipId: string, copy: HighlightClipCopy, replaced: boolean): UnitOutcome {
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: { clipId, copy },
      ...(replaced ? { degraded: true } : {}),
    };
  }

  /** The text the clip already has stays; `degraded` says a model could not write it. */
  private keep(clipId: string, degraded: boolean): UnitOutcome {
    return { kind: HighlightUnitOutcomeKind.DONE, result: { clipId, copy: null }, degraded };
  }
}
