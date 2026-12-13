import { HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { HIGHLIGHT_MODEL_GATEWAY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type { HighlightModelPrompt } from '../../contracts/types/highlight-model.types';
import type { StageContext } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_CAPTION_CORRECTION_ATTEMPTS,
  HIGHLIGHT_CAPTION_CORRECTION_BATCH,
  HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_CORRECTION_REQUEST_PREFIX,
} from '../constants/highlight-caption-correction.constants';
import { highlightCaptionCorrectionReplySchema } from '../schemas/highlight-caption.schema';
import type {
  HighlightAcceptedCorrections,
  HighlightCaptionContext,
  HighlightCaptionLineToTranslate,
  HighlightCorrectionOutcome,
  HighlightSpokenPhrase,
} from '../types/highlight-caption.types';
import {
  highlightAcceptedCorrections,
  highlightApplyCorrections,
  highlightCorrectionPrompt,
  highlightCorrectionTerms,
  highlightCorrectionTitle,
  highlightInScript,
  highlightUntrustedPhrases,
} from '../utilities/highlight-caption-correction.utility';
import { highlightDominantLanguage } from '../utilities/highlight-caption-timing.utility';

/**
 * The correction pass of one clip (owner answer 3, 2026-12-13): one platform TEXT-chain call, through
 * the same gateway the caption translation uses, so the worker holds no key. It receives the clip's
 * heard lines, the speech just before and after, the job title and the research terms, and may only
 * fix words that were clearly misheard, or mark a line it cannot trust as dropped. Its reply is
 * checked line by line (see `highlightAcceptedCorrections`); a line that breaks a rule keeps its
 * heard words. An unusable reply is asked for once more, then the heard lines are kept and the track
 * says `correctionFailed`. The pass is an improvement, never a reason for a clip not to render: a
 * pause (an empty wallet or allowance) counts as a failed pass and the clip is captioned as heard.
 */
@Injectable()
export class HighlightCaptionCorrectionManager {
  private readonly logger = new Logger(HighlightCaptionCorrectionManager.name);

  constructor(
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly models?: ModelGatewayPort,
  ) {}

  async correct(
    ctx: StageContext,
    clipId: string,
    phrases: readonly HighlightSpokenPhrase[],
    family: string | null,
    context: HighlightCaptionContext,
    signal: AbortSignal,
  ): Promise<HighlightCorrectionOutcome> {
    if (phrases.length === 0) return { phrases: [...phrases], failed: false };
    const untrusted = highlightUntrustedPhrases(phrases);
    // Speech around the clip is read only in the script the clip is spoken in.
    const around = {
      before: context.before.filter((line) => highlightInScript(line, family)),
      after: context.after.filter((line) => highlightInScript(line, family)),
    };
    const language = highlightDominantLanguage(phrases) ?? family ?? 'und';
    const title = highlightCorrectionTitle(ctx.job.title);
    const terms = highlightCorrectionTerms(ctx.job.contextBrief);
    const corrections: HighlightAcceptedCorrections = {
      changed: new Map(),
      dropped: new Set(),
      refused: new Set(),
    };
    const failedIds = new Set<number>();
    for (let at = 0; at < phrases.length; at += HIGHLIGHT_CAPTION_CORRECTION_BATCH) {
      signal.throwIfAborted();
      const lines = phrases
        .slice(at, at + HIGHLIGHT_CAPTION_CORRECTION_BATCH)
        .map((phrase, offset) => ({ id: at + offset, text: phrase.text }));
      const accepted = await this.ask(ctx, {
        clipId,
        at,
        signal,
        lines,
        family,
        prompt: highlightCorrectionPrompt({ lines, language, title, terms, context: around }),
      });
      if (accepted === null) {
        for (const line of lines) failedIds.add(line.id);
        continue;
      }
      for (const [id, text] of accepted.changed) corrections.changed.set(id, text);
      for (const id of accepted.dropped) corrections.dropped.add(id);
      for (const id of accepted.refused) corrections.refused.add(id);
    }
    signal.throwIfAborted();
    if (failedIds.size > 0) {
      this.logger.warn(`caption correction failed jobId=${ctx.job.id} clipId=${clipId}`);
    }
    return {
      phrases: highlightApplyCorrections(phrases, corrections, failedIds, untrusted),
      failed: failedIds.size > 0,
    };
  }

  /** One batch: the accepted corrections, or null after the call and its one retry gave nothing usable. */
  private async ask(
    ctx: StageContext,
    batch: {
      clipId: string;
      at: number;
      signal: AbortSignal;
      lines: readonly HighlightCaptionLineToTranslate[];
      family: string | null;
      prompt: HighlightModelPrompt;
    },
  ): Promise<HighlightAcceptedCorrections | null> {
    const { clipId, at, signal, lines, family, prompt } = batch;
    if (this.models === undefined) return null;
    for (let attempt = 1; attempt <= HIGHLIGHT_CAPTION_CORRECTION_ATTEMPTS; attempt += 1) {
      signal.throwIfAborted();
      const reply = await this.models.invokePlatform({
        requestId: `${HIGHLIGHT_CAPTION_CORRECTION_REQUEST_PREFIX}:${clipId}:${String(attempt)}:${String(at)}`,
        jobId: ctx.job.id,
        userId: ctx.job.userId,
        stage: HighlightStage.RENDER,
        chain: HighlightPlatformChain.TEXT,
        policy: ctx.policy,
        prompt,
        images: [],
        schema: highlightCaptionCorrectionReplySchema,
        maxOutputTokens: HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
        signal,
      });
      // A pause is not retried: the same wallet or allowance would refuse again.
      if (reply.kind === HighlightModelResultKind.PAUSED) return null;
      if (reply.kind !== HighlightModelResultKind.OK) continue;
      const accepted = highlightAcceptedCorrections(lines, reply.value, family);
      if (accepted !== null) return accepted;
    }
    return null;
  }
}
