import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage, Locale } from '@claw/shared-types';

import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type {
  StageContext,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HIGHLIGHT_RESEARCH_REQUEST_PREFIX } from '../../research/constants/highlight-research.constants';
import { highlightBriefTerms } from '../../research/utilities/highlight-brief-terms.utility';
import { highlightBriefSources } from '../../research/utilities/highlight-brief.utility';
import { HighlightSelectionRepository } from '../../selection/repositories/highlight-selection.repository';
import {
  HIGHLIGHT_CLIP_QUERY_BRIEF_TERM_CHARS,
  HIGHLIGHT_CLIP_QUERY_BRIEF_TERMS,
  HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS,
} from '../constants/highlight-clip-research.constants';
import { HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT } from '../constants/highlight-clip-research-prompt.constants';
import { HIGHLIGHT_COPY_MAX_SPEECH_LINES } from '../constants/highlight-copy.constants';
import { HIGHLIGHT_COPY_GONE_CLIP_STATUSES } from '../constants/highlight-copy-query.constants';
import { HighlightCopyRepository } from '../repositories/highlight-copy.repository';
import {
  highlightClipResearchInputSchema,
  highlightClipResearchReplySchema,
} from '../schemas/highlight-clip-research.schema';
import { HighlightCopyPortsService } from '../services/highlight-copy-ports.service';
import type { HighlightClipSheet } from '../types/highlight-copy.types';
import { highlightClipResearchQuery } from '../utilities/highlight-clip-research-query.utility';
import { buildHighlightClipResearchPrompt } from '../utilities/highlight-clip-research-prompt.utility';
import { groundHighlightClipSheet } from '../utilities/highlight-clip-sheet.utility';
import { highlightClipSpokenLines } from '../utilities/highlight-clip-speech.utility';

/**
 * `research:R`: one web search and one platform text call for one clip. The search is built from the
 * clip's own words, the topic and the brief's names (never a link, the user's note or the style
 * request) and goes through the same sanitizer and client as RESEARCH. The model writes a fact sheet
 * and keywords from the numbered sources only, and what survives the grounding is the sheet the
 * clip's copy call reads. Both calls are platform-paid. Optional all the way: a clip that is gone or
 * edited costs nothing, and every failure ends the unit DONE with no sheet, so copy is written as it
 * always was. A failure is never retried: that would search again, and the sheet is only an extra.
 */
@Injectable()
export class HighlightClipResearchManager {
  private readonly logger = new Logger(HighlightClipResearchManager.name);

  constructor(
    private readonly repository: HighlightCopyRepository,
    private readonly material: HighlightSelectionRepository,
    private readonly ports: HighlightCopyPortsService,
  ) {}

  async run(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const { clipId } = highlightClipResearchInputSchema.parse(unit.input);
    const clip = await this.repository.findClip(ctx.job.id, clipId);
    const isGone =
      clip === null ||
      (HIGHLIGHT_COPY_GONE_CLIP_STATUSES as readonly string[]).includes(clip.status);
    // Nothing to write a sheet for: nothing is spent.
    if (isGone || clip.editedByUser) return this.done(clipId, null, false);
    const range = { startMs: clip.startMs, endMs: clip.endMs };
    const spoken = highlightClipSpokenLines(
      await this.material.listSpeech(ctx.job.id, range, HIGHLIGHT_COPY_MAX_SPEECH_LINES),
      range,
    );
    // The runtime already read the stored brief through its schema.
    const known = ctx.job.contextBrief;
    const query = highlightClipResearchQuery({
      brief: known,
      title: ctx.job.title,
      category: clip.category,
      spoken,
    });
    if (query === null) return this.done(clipId, null, false);
    const notes = await this.ports.research.search({
      query,
      userId: ctx.job.userId,
      jobId: ctx.job.id,
      language: toEnumMember(Locale, known?.eventLanguage ?? known?.sourceLanguage ?? ''),
      signal,
    });
    // An aborted unit is dropped by the engine and asked again; an empty answer is not stored.
    if (signal.aborted) return this.aborted();
    // Nothing found is common (a private or niche video) and is no failure: no mark.
    if (notes.length === 0) return this.done(clipId, null, false);
    const sources = highlightBriefSources(notes);
    const result = await this.ports.models.invokePlatform({
      requestId: `${HIGHLIGHT_RESEARCH_REQUEST_PREFIX}:${ctx.job.id}:${unit.unitKey}`,
      jobId: ctx.job.id,
      userId: ctx.job.userId,
      stage: HighlightStage.COPY,
      images: [],
      chain: HighlightPlatformChain.TEXT,
      policy: ctx.policy,
      signal,
      prompt: {
        system: HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT,
        user: buildHighlightClipResearchPrompt({
          category: clip.category,
          topic: known?.topic ?? ctx.job.title,
          spoken,
          sources,
        }),
      },
      schema: highlightClipResearchReplySchema,
      maxOutputTokens: HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS,
    });
    if (signal.aborted) return this.aborted();
    if (result.kind !== HighlightModelResultKind.OK) {
      this.logger.warn(`clip research kept no sheet jobId=${ctx.job.id} unit=${unit.unitKey}`);
      return this.done(clipId, null, true);
    }
    const sheet = groundHighlightClipSheet(result.value, sources, {
      spoken: spoken.join(' '),
      terms: highlightBriefTerms(
        known,
        HIGHLIGHT_CLIP_QUERY_BRIEF_TERMS,
        HIGHLIGHT_CLIP_QUERY_BRIEF_TERM_CHARS,
      ),
    });
    return this.done(clipId, sheet, false);
  }

  private aborted(): UnitOutcome {
    return {
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY,
    };
  }

  /** `degraded` says the model could not give what was asked; the clip keeps today's copy. */
  private done(clipId: string, sheet: HighlightClipSheet | null, degraded: boolean): UnitOutcome {
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: { clipId, sheet },
      ...(degraded ? { degraded: true } : {}),
    };
  }
}
