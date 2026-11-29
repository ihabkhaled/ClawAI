import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  HighlightActivityKind,
  HighlightEventType,
  HighlightStage,
  Locale,
} from '@claw/shared-types';

import { HIGHLIGHT_MAX_UNIT_ATTEMPTS } from '../../contracts/constants/highlight-engine.constants';
import {
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_RESEARCH_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightModelResultKind } from '../../contracts/enums/highlight-model-result-kind.enum';
import { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type { ResearchPort } from '../../contracts/ports/highlight-research.port';
import type { HighlightResearchNoteInput } from '../../contracts/types/highlight-research.types';
import type {
  StageContext,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import {
  HIGHLIGHT_BRIEF_SYSTEM_PROMPT,
  HIGHLIGHT_IDENTIFY_SYSTEM_PROMPT,
} from '../constants/highlight-research-prompt.constants';
import {
  HIGHLIGHT_BRIEF_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_IDENTIFY_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_RESEARCH_REQUEST_PREFIX,
} from '../constants/highlight-research.constants';
import { HighlightResearchRepository } from '../repositories/highlight-research.repository';
import {
  highlightBriefInputSchema,
  highlightBriefReplySchema,
  highlightIdentifyReplySchema,
  highlightPlannedQuerySchema,
} from '../schemas/highlight-research-reply.schema';
import type {
  HighlightBriefInput,
  HighlightResearchCall,
} from '../types/highlight-research-stage.types';
import { groundHighlightBrief } from '../utilities/highlight-brief-grounding.utility';
import {
  assembleHighlightBrief,
  emptyHighlightEntries,
  highlightBriefSources,
} from '../utilities/highlight-brief.utility';
import { toHighlightIdentifyResult } from '../utilities/highlight-identify.utility';
import {
  buildHighlightBriefPrompt,
  buildHighlightIdentifyPrompt,
  sampleHighlightSpeech,
} from '../utilities/highlight-research-prompt.utility';

/**
 * The work of the three RESEARCH units. Identify and the brief are platform-paid calls to the text
 * chain; each query is one SEARCH_ONLY run. Speech, the title, the note and every web page are
 * data: they are cleaned and fenced, and no reply can change anything but the brief.
 */
@Injectable()
export class HighlightResearchManager {
  constructor(
    private readonly repository: HighlightResearchRepository,
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly models?: ModelGatewayPort,
    @Optional() @Inject(HIGHLIGHT_RESEARCH_PORT) private readonly research?: ResearchPort,
    @Optional() @Inject(HIGHLIGHT_EVENT_PORT) private readonly events?: EventPort,
  ) {}

  /** False until both ports exist: without them the stage is not registered. */
  isAvailable(): boolean {
    return this.models !== undefined && this.research !== undefined;
  }

  async identify(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const { job } = ctx;
    const speech = await this.repository.listSpeech(job.id);
    const user = buildHighlightIdentifyPrompt({
      title: job.title,
      userNote: job.userNote,
      platform: job.platform,
      durationMs: job.durationMs,
      categories: job.categories,
      speechSample: sampleHighlightSpeech(speech),
    });
    const result = await this.gateway().invokePlatform({
      ...this.call(ctx, unit, signal),
      prompt: { system: HIGHLIGHT_IDENTIFY_SYSTEM_PROMPT, user },
      schema: highlightIdentifyReplySchema,
      maxOutputTokens: HIGHLIGHT_IDENTIFY_MAX_OUTPUT_TOKENS,
    });
    if (result.kind === HighlightModelResultKind.PAUSED) {
      return { kind: HighlightUnitOutcomeKind.PAUSE, reason: result.reason };
    }
    if (result.kind !== HighlightModelResultKind.OK) {
      return { kind: HighlightUnitOutcomeKind.RETRY, errorCode: result.errorCode };
    }
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: toHighlightIdentifyResult(result.value, job.durationMs),
    };
  }

  /** One search. A failed or empty search is a done unit that degrades the stage. */
  async query(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const planned = highlightPlannedQuerySchema.parse(unit.input);
    await this.announce(ctx.job.id, HighlightActivityKind.RESEARCH_QUERY, planned.query, null);
    const notes = await this.searcher().search({
      query: planned.query,
      userId: ctx.job.userId,
      jobId: ctx.job.id,
      language: toEnumMember(Locale, planned.language ?? ''),
      signal,
    });
    const first = notes.at(0);
    if (first !== undefined) {
      await this.announce(ctx.job.id, HighlightActivityKind.RESEARCH_SOURCE, first.title, first);
    }
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: { query: planned.query, notes: notes.map((note) => ({ ...note })) },
      degraded: notes.length === 0,
    };
  }

  async brief(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const input = highlightBriefInputSchema.parse(unit.input);
    const sources = highlightBriefSources(await this.repository.listNotes(ctx.job.id));
    if (sources.length === 0) return this.topicOnly(input, input.partial);
    const result = await this.gateway().invokePlatform({
      ...this.call(ctx, unit, signal),
      prompt: {
        system: HIGHLIGHT_BRIEF_SYSTEM_PROMPT,
        user: buildHighlightBriefPrompt(input.identify, sources),
      },
      schema: highlightBriefReplySchema,
      maxOutputTokens: HIGHLIGHT_BRIEF_MAX_OUTPUT_TOKENS,
    });
    if (result.kind === HighlightModelResultKind.PAUSED) {
      return { kind: HighlightUnitOutcomeKind.PAUSE, reason: result.reason };
    }
    if (result.kind !== HighlightModelResultKind.OK) {
      // The last attempt keeps what is known (the topic) instead of leaving no brief at all.
      return unit.attempts >= HIGHLIGHT_MAX_UNIT_ATTEMPTS && !signal.aborted
        ? this.topicOnly(input, true)
        : { kind: HighlightUnitOutcomeKind.RETRY, errorCode: result.errorCode };
    }
    const brief = assembleHighlightBrief({
      identify: input.identify,
      grounded: groundHighlightBrief(result.value, sources),
      searched: true,
      partial: input.partial,
    });
    return { kind: HighlightUnitOutcomeKind.DONE, result: brief, degraded: input.partial };
  }

  private topicOnly(input: HighlightBriefInput, degraded: boolean): UnitOutcome {
    const brief = assembleHighlightBrief({
      identify: input.identify,
      grounded: emptyHighlightEntries(),
      searched: false,
      partial: degraded,
    });
    return { kind: HighlightUnitOutcomeKind.DONE, result: brief, degraded };
  }

  private call(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): HighlightResearchCall {
    return {
      requestId: `${HIGHLIGHT_RESEARCH_REQUEST_PREFIX}:${ctx.job.id}:${unit.unitKey}`,
      jobId: ctx.job.id,
      userId: ctx.job.userId,
      stage: HighlightStage.RESEARCH,
      images: [],
      chain: HighlightPlatformChain.TEXT,
      policy: ctx.policy,
      signal,
    };
  }

  private async announce(
    jobId: string,
    kind: HighlightActivityKind,
    text: string,
    note: HighlightResearchNoteInput | null,
  ): Promise<void> {
    await this.events?.publish(jobId, {
      type: HighlightEventType.ACTIVITY,
      data: {
        stage: HighlightStage.RESEARCH,
        kind,
        text,
        host: note?.host ?? null,
        url: note?.url ?? null,
      },
    });
  }

  private gateway(): ModelGatewayPort {
    if (this.models === undefined) throw new Error('HIGHLIGHT_MODEL_GATEWAY_PORT is not provided');
    return this.models;
  }

  private searcher(): ResearchPort {
    if (this.research === undefined) throw new Error('HIGHLIGHT_RESEARCH_PORT is not provided');
    return this.research;
  }
}
