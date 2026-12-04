import { HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { baseLanguage } from '../../../../common/utilities/language.utility';
import { HIGHLIGHT_MODEL_GATEWAY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type { StageContext } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_CAPTION_TRANSLATION_ATTEMPTS,
  HIGHLIGHT_CAPTION_TRANSLATION_BATCH,
  HIGHLIGHT_CAPTION_TRANSLATION_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_TRANSLATION_REQUEST_PREFIX,
} from '../constants/highlight-caption-translation.constants';
import { HighlightRenderRepository } from '../repositories/highlight-render.repository';
import {
  highlightCaptionDocumentSchema,
  highlightCaptionReplySchema,
} from '../schemas/highlight-caption.schema';
import type {
  HighlightCaptionLineToTranslate,
  HighlightCaptionOutcome,
  HighlightTranslationOutcome,
} from '../types/highlight-caption.types';
import type { HighlightRenderClip } from '../types/highlight-render-records.types';
import type { HighlightCutRange } from '../types/highlight-render.types';
import { highlightClipPhrases } from '../utilities/highlight-caption-timing.utility';
import {
  highlightAcceptedTranslations,
  highlightNativeCaptions,
  highlightTranslatedCaptions,
  highlightTranslationPrompt,
} from '../utilities/highlight-caption-translation.utility';

/**
 * A clip's caption track in the job's output language: the stored one, else built from the
 * transcript and translated when the speech is in another language. Translation is platform-paid
 * (the policy's TEXT chain): the render price covers it, so it never moves the job towards the
 * user's approved maximum. When no usable translation comes back, the original speech is captioned
 * and the track says so.
 */
@Injectable()
export class HighlightCaptionManager {
  private readonly logger = new Logger(HighlightCaptionManager.name);

  constructor(
    private readonly repository: HighlightRenderRepository,
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly models?: ModelGatewayPort,
  ) {}

  async captions(
    ctx: StageContext,
    clip: HighlightRenderClip,
    cut: HighlightCutRange,
    signal: AbortSignal,
  ): Promise<HighlightCaptionOutcome> {
    const target = baseLanguage(ctx.job.outputLanguage) ?? ctx.job.outputLanguage;
    const stored = highlightCaptionDocumentSchema.safeParse(clip.captions);
    // The other shape of this clip already made the track: both files then say the same thing.
    if (stored.success && stored.data.targetLanguage === target) {
      return { paused: null, captions: stored.data };
    }
    const lines = await this.repository.listTranscript(ctx.job.id, cut);
    const phrases = highlightClipPhrases(lines, cut);
    const needed = phrases.flatMap((phrase, id) =>
      phrase.language === target ? [] : [{ id, text: phrase.text }],
    );
    if (needed.length === 0) {
      return { paused: null, captions: highlightNativeCaptions(phrases, target) };
    }
    const translated = await this.translate(ctx, clip.id, needed, target, signal);
    return translated.paused === null
      ? {
          paused: null,
          captions: highlightTranslatedCaptions(phrases, needed, translated.lines, target),
        }
      : { paused: translated.paused, captions: null };
  }

  private async translate(
    ctx: StageContext,
    clipId: string,
    needed: readonly HighlightCaptionLineToTranslate[],
    target: string,
    signal: AbortSignal,
  ): Promise<HighlightTranslationOutcome> {
    const lines = new Map<number, string>();
    for (let attempt = 1; attempt <= HIGHLIGHT_CAPTION_TRANSLATION_ATTEMPTS; attempt += 1) {
      const pending = needed.filter((line) => !lines.has(line.id));
      for (let at = 0; at < pending.length; at += HIGHLIGHT_CAPTION_TRANSLATION_BATCH) {
        signal.throwIfAborted();
        const batch = pending.slice(at, at + HIGHLIGHT_CAPTION_TRANSLATION_BATCH);
        const reply = await this.models?.invokePlatform({
          requestId: `${HIGHLIGHT_CAPTION_TRANSLATION_REQUEST_PREFIX}:${clipId}:${String(attempt)}:${String(at)}`,
          jobId: ctx.job.id,
          userId: ctx.job.userId,
          stage: HighlightStage.RENDER,
          chain: HighlightPlatformChain.TEXT,
          policy: ctx.policy,
          prompt: highlightTranslationPrompt(batch, target, ctx.job.styleInstructions),
          images: [],
          schema: highlightCaptionReplySchema,
          maxOutputTokens: HIGHLIGHT_CAPTION_TRANSLATION_MAX_OUTPUT_TOKENS,
          signal,
        });
        if (reply?.kind === HighlightModelResultKind.PAUSED) {
          return { paused: reply.reason, lines: null };
        }
        if (reply?.kind !== HighlightModelResultKind.OK) continue;
        for (const [id, text] of highlightAcceptedTranslations(batch, reply.value, target)) {
          lines.set(id, text);
        }
      }
      if (needed.every((line) => lines.has(line.id))) break;
    }
    signal.throwIfAborted();
    if (needed.some((line) => !lines.has(line.id))) {
      this.logger.warn(`captions left untranslated jobId=${ctx.job.id} clipId=${clipId}`);
    }
    return { paused: null, lines };
  }
}
