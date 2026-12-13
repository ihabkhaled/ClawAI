import { HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { baseLanguage } from '../../../../common/utilities/language.utility';
import { HIGHLIGHT_MODEL_GATEWAY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type { StageContext } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_CAPTION_CORRECTION_CONTEXT_LINES,
  HIGHLIGHT_CAPTION_CORRECTION_CONTEXT_MS,
} from '../constants/highlight-caption-correction.constants';
import {
  HIGHLIGHT_CAPTION_TRANSLATION_ATTEMPTS,
  HIGHLIGHT_CAPTION_TRANSLATION_BATCH,
  HIGHLIGHT_CAPTION_TRANSLATION_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_TRANSLATION_REQUEST_PREFIX,
} from '../constants/highlight-caption-translation.constants';
import { HIGHLIGHT_CLIP_SPEECH_PORT } from '../constants/highlight-render-tokens.constants';
import { HighlightCaptionCorrectionManager } from './highlight-caption-correction.manager';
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
import type { HighlightClipSpeechPort } from '../types/highlight-clip-speech.types';
import type {
  HighlightRenderClip,
  HighlightTranscriptLine,
} from '../types/highlight-render-records.types';
import type { HighlightCutRange } from '../types/highlight-render.types';
import {
  highlightCaptionContext,
  highlightClipPhrases,
} from '../utilities/highlight-caption-timing.utility';
import { highlightScreenPhrases } from '../utilities/highlight-caption-script.utility';
import {
  highlightCorrectionTerms,
  highlightCorrectionTitle,
} from '../utilities/highlight-caption-correction.utility';
import {
  highlightHeardLines,
  highlightTranscriptRange,
} from '../utilities/highlight-clip-speech.utility';
import {
  highlightAcceptedTranslations,
  highlightNativeCaptions,
  highlightTranslatedCaptions,
  highlightTranslationPrompt,
  isCaptionInTargetLanguage,
} from '../utilities/highlight-caption-translation.utility';

/**
 * A clip's caption track in the job's output language: the stored one, else built from what the clip
 * says. The words come from the clip heard again by the clip speech port when one is provided
 * (otherwise the stored transcript), are screened (a line in another script than the clip is spoken
 * in, and an unintelligible one, is dropped and never translated), corrected from context by one
 * platform text call, translated when the speech is in another language, and cut into cues of two
 * to three seconds. Both model steps are platform-paid (the policy's TEXT chain): the render price
 * covers them, so they never move the job towards the user's approved maximum. When no usable
 * correction comes back the heard words are captioned and the track says `correctionFailed`; when no
 * usable translation comes back the original speech is captioned and it says `translationFailed`.
 */
@Injectable()
export class HighlightCaptionManager {
  private readonly logger = new Logger(HighlightCaptionManager.name);

  constructor(
    private readonly repository: HighlightRenderRepository,
    private readonly correction: HighlightCaptionCorrectionManager,
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly models?: ModelGatewayPort,
    @Optional()
    @Inject(HIGHLIGHT_CLIP_SPEECH_PORT)
    private readonly clipSpeech?: HighlightClipSpeechPort,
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
    const transcript = await this.repository.listTranscript(
      ctx.job.id,
      highlightTranscriptRange(cut),
    );
    const heard = await this.hear(ctx, clip, cut, signal);
    const screened = highlightScreenPhrases(highlightClipPhrases(heard ?? transcript, cut));
    const corrected = await this.correction.correct(
      ctx,
      clip.id,
      screened.kept,
      screened.family,
      highlightCaptionContext(
        transcript,
        cut,
        HIGHLIGHT_CAPTION_CORRECTION_CONTEXT_MS,
        HIGHLIGHT_CAPTION_CORRECTION_CONTEXT_LINES,
      ),
      signal,
    );
    const { phrases } = corrected;
    // A line already in the job's language is never sent to translation.
    const needed = phrases.flatMap((phrase, id) =>
      isCaptionInTargetLanguage(phrase, target) ? [] : [{ id, text: phrase.text }],
    );
    const flagged = { correctionFailed: corrected.failed };
    if (needed.length === 0) {
      return {
        paused: null,
        captions: { ...highlightNativeCaptions(phrases, target), ...flagged },
      };
    }
    const translated = await this.translate(ctx, clip.id, needed, target, signal);
    return translated.paused === null
      ? {
          paused: null,
          captions: {
            ...highlightTranslatedCaptions(phrases, needed, translated.lines, target),
            ...flagged,
          },
        }
      : { paused: translated.paused, captions: null };
  }

  /**
   * The clip heard again by the clip speech port, as transcript lines; null when the port is not
   * provided, answers nothing usable or fails (the stored transcript is captioned then). A cancel
   * still stops the unit.
   */
  private async hear(
    ctx: StageContext,
    clip: HighlightRenderClip,
    cut: HighlightCutRange,
    signal: AbortSignal,
  ): Promise<HighlightTranscriptLine[] | null> {
    if (this.clipSpeech === undefined) return null;
    const brief = ctx.job.contextBrief;
    try {
      const pieces = await this.clipSpeech.hearClip({
        jobId: ctx.job.id,
        userId: ctx.job.userId,
        clipId: clip.id,
        startMs: cut.startMs,
        endMs: cut.startMs + cut.durationMs,
        languageHint: brief?.eventLanguage ?? brief?.sourceLanguage ?? null,
        title: highlightCorrectionTitle(ctx.job.title) || null,
        terms: highlightCorrectionTerms(brief),
        policy: ctx.policy,
        generation: ctx.lease.generation,
        signal,
      });
      return highlightHeardLines(pieces);
    } catch {
      signal.throwIfAborted();
      this.logger.warn(`clip speech unavailable jobId=${ctx.job.id} clipId=${clip.id}`);
      return null;
    }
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
