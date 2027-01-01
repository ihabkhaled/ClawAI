import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { LiveStreamEventType } from '../../../common/enums/live-stream-event-type.enum';
import { baseLanguage, cardLanguage } from '../../../common/utilities/language.utility';
import { introducesLinksOrMarkup } from '../../../common/utilities/plain-text.utility';
import { LiveFeedEventKind } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import { SUMMARY_ACCESS_SCOPE_PREFIX } from '../../sources/constants/sources.constants';
import { LiveResearchClient } from '../adapters/research.adapter';
import {
  CONTEXT_BRIEF_MAX_OUTPUT_TOKENS,
  CONTEXT_EVENT_KEY,
  CONTEXT_FIRST_REFRESH_MS,
  CONTEXT_KEYWORD_MAX_OUTPUT_TOKENS,
  CONTEXT_KEYWORD_WINDOW_CHARS,
  CONTEXT_KEYWORDS_PER_WINDOW,
  CONTEXT_MAX_CARD_CHARS,
  CONTEXT_MAX_FACTS,
  CONTEXT_MAX_KEYWORD_WINDOWS,
  CONTEXT_MAX_SEGMENTS,
  CONTEXT_MAX_TERMS,
  CONTEXT_QUERY_MAX_CHARS,
  CONTEXT_QUERY_MAX_OUTPUT_TOKENS,
  CONTEXT_REFRESH_MIN_GROWTH,
} from '../constants/context-brief.constants';
import {
  CONTEXT_BRIEF_SYSTEM_PROMPT,
  CONTEXT_KEYWORDS_SYSTEM_PROMPT,
  CONTEXT_QUERIES_SYSTEM_PROMPT,
} from '../constants/prompts.constants';
import { LeaseLostError } from '../errors/processing.errors';
import {
  contextBriefReplySchema,
  contextKeywordsReplySchema,
  contextQueriesReplySchema,
} from '../schemas/processing.schemas';
import { FencedRunWriter } from '../services/fenced-run-writer.service';
import { LiveCouncilService } from '../services/live-council.service';
import { RunEventEmitter } from '../services/run-event-emitter.service';
import type {
  ContextBriefContent,
  ContextQueryPlan,
  ContextSource,
  ContextWriteInput,
} from '../types/context-brief.types';
import type { LiveCouncilChains, RunMemory, WorkerContext } from '../types/processing.types';
import {
  citedFacts,
  fallbackQueries,
  mergeKeywords,
  renderContextBody,
  transcriptWindows,
} from '../utilities/context-brief.utility';
import { feedEventMessage } from '../utilities/feed-event.utility';
import { extractJsonObject } from '../utilities/json-reply.utility';
import { sanitizeStreamText, streamDataBlock } from '../utilities/stream-prompt.utility';
import { TranslationManager } from './translation.manager';

/**
 * The research-backed context of a stream or video (owner 2026-11-29): hundreds of keywords from
 * everything said, up to `maxQueries` web searches planned from them, the pages read, then the
 * topic, background, explained terms and cited facts, in the viewer's language. Platform-paid like
 * the rest of the analysis, bounded by the policy's `contextBrief`. A failed step never invents.
 */
@Injectable()
export class ContextBriefManager {
  private readonly logger = new Logger(ContextBriefManager.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: FencedRunWriter,
    private readonly council: LiveCouncilService,
    private readonly policy: LivePolicyService,
    private readonly events: RunEventEmitter,
    private readonly translations: TranslationManager,
    private readonly research: LiveResearchClient,
  ) {}

  /** A live stream gets its context after five minutes, then on the policy interval. */
  async refresh(context: WorkerContext, memory: RunMemory, now = Date.now()): Promise<void> {
    const last = memory.contextBrief.lastWallAt;
    const since = last === 0 ? context.startedAt.getTime() : last;
    if (now - since < CONTEXT_FIRST_REFRESH_MS) return;
    const { config } = await this.policy.active();
    if (last !== 0 && now - last < config.contextBrief.refreshSeconds * 1000) return;
    memory.contextBrief.lastWallAt = now;
    if (await this.isSummaryRun(context.lease.runId)) return;
    await this.write(context, memory);
  }

  async write(context: WorkerContext, memory: RunMemory): Promise<void> {
    const runId = context.lease.runId;
    const { config } = await this.policy.active();
    const budget = config.contextBrief;
    if (!budget.enabled) return;
    const lines = await this.transcript(runId);
    const chars = lines.reduce((total, line) => total + line.text.length, 0);
    const grown = chars >= memory.contextBrief.sourceChars * CONTEXT_REFRESH_MIN_GROWTH;
    const first = lines[0];
    const last = lines.at(-1);
    if (!first || !last || chars < budget.minTranscriptChars || !grown) return;
    memory.contextBrief.sourceChars = chars;
    const helper: LiveCouncilChains = { main: config.summaryModelChain, council: [] };
    const keywords = await this.keywords(
      context,
      helper,
      { label: 'TRANSCRIPT:', lines: lines.map((line) => line.text) },
      budget.maxKeywords,
    );
    if (keywords.length === 0) return;
    const input: ContextWriteInput = {
      language: await this.viewerLanguage(runId, memory.spokenLanguage),
      title: (await this.streamTitle(runId)) ?? memory.openCard?.title ?? keywords[0] ?? '',
      cards: await this.cardDigest(runId),
      keywords,
      sources: [],
    };
    const queries = await this.queries(context, helper, input, budget.maxQueries);
    input.sources = await this.research.deepSearch({
      queries,
      depth: budget.researchDepth,
      languages: this.researchLanguages(memory.spokenLanguage, input.language),
      requestId: `live-context:${runId}:${String(chars)}`,
    });
    // The pages read name far more of the topic than the speech alone (owner: hundreds of keywords).
    const researched = await this.keywords(
      context,
      helper,
      {
        label: 'WEB PAGES:',
        lines: input.sources.map((source) => `${source.title}. ${source.excerpt}`),
      },
      budget.maxKeywords,
    );
    input.keywords = mergeKeywords([keywords, researched], budget.maxKeywords);
    const chains = { main: config.summaryModelChain, council: config.councilModelChain };
    const brief = await this.brief(context, chains, input);
    if (!brief) return;
    await this.publish(context, brief, input, { startAt: first.startAt, endAt: last.endAt });
    this.logger.log(
      `context: run=${runId} keywords=${String(input.keywords.length)} queries=${String(queries.length)} sources=${String(input.sources.length)} facts=${String(brief.content.facts.length)}`,
    );
  }

  /** Every window of the text names its keywords; they are merged and ranked. */
  private async keywords(
    context: WorkerContext,
    chains: LiveCouncilChains,
    text: { label: string; lines: readonly string[] },
    max: number,
  ): Promise<string[]> {
    const lists: string[][] = [];
    const windows = transcriptWindows(
      text.lines,
      CONTEXT_KEYWORD_WINDOW_CHARS,
      CONTEXT_MAX_KEYWORD_WINDOWS,
    );
    for (const window of windows) {
      const source = [
        `KEYWORDS_WANTED: ${String(CONTEXT_KEYWORDS_PER_WINDOW)}`,
        text.label,
        sanitizeStreamText(window),
      ].join('\n');
      const reply = await this.ask(
        context,
        chains,
        {
          system: CONTEXT_KEYWORDS_SYSTEM_PROMPT,
          source,
          maxTokens: CONTEXT_KEYWORD_MAX_OUTPUT_TOKENS,
        },
        (content) => contextKeywordsReplySchema.safeParse(extractJsonObject(content)).data ?? null,
      );
      if (reply) lists.push(reply.keywords);
    }
    return mergeKeywords(lists, max);
  }

  private async queries(
    context: WorkerContext,
    chains: LiveCouncilChains,
    input: ContextWriteInput,
    max: number,
  ): Promise<string[]> {
    const source = [
      `QUERIES_WANTED: ${String(max)}`,
      `TITLE: ${sanitizeStreamText(input.title)}`,
      'CARDS:',
      input.cards,
      `KEYWORDS: ${sanitizeStreamText(input.keywords.join(', '))}`,
    ].join('\n');
    const plan = await this.ask<ContextQueryPlan>(
      context,
      chains,
      { system: CONTEXT_QUERIES_SYSTEM_PROMPT, source, maxTokens: CONTEXT_QUERY_MAX_OUTPUT_TOKENS },
      (content) => {
        const reply = contextQueriesReplySchema.safeParse(extractJsonObject(content));
        if (!reply.success) return null;
        const queries = reply.data.queries
          .filter((query) => !query.includes('://'))
          .map((query) => query.slice(0, CONTEXT_QUERY_MAX_CHARS));
        return queries.length === 0 ? null : { queries: queries.slice(0, max) };
      },
    );
    return plan?.queries ?? fallbackQueries(input.title, input.keywords, max);
  }

  private async brief(
    context: WorkerContext,
    chains: LiveCouncilChains,
    input: ContextWriteInput,
  ): Promise<{ title: string; content: ContextBriefContent } | null> {
    const source = [
      `OUTPUT_LANGUAGE: ${input.language}`,
      `TITLE: ${sanitizeStreamText(input.title)}`,
      'CARDS:',
      input.cards,
      `KEYWORDS: ${sanitizeStreamText(input.keywords.join(', '))}`,
      'SOURCES:',
      this.sourceBlock(input.sources),
    ].join('\n');
    return this.ask(
      context,
      chains,
      { system: CONTEXT_BRIEF_SYSTEM_PROMPT, source, maxTokens: CONTEXT_BRIEF_MAX_OUTPUT_TOKENS },
      (content) => this.parseBrief(content, source, input.sources.length),
    );
  }

  private parseBrief(
    content: string,
    source: string,
    sourceCount: number,
  ): { title: string; content: ContextBriefContent } | null {
    const reply = contextBriefReplySchema.safeParse(extractJsonObject(content));
    if (!reply.success) return null;
    const { title, topic, context, explanation, facts } = reply.data;
    const written = [
      title,
      topic,
      context,
      ...explanation.flatMap((item) => [item.term, item.text]),
      ...facts.map((fact) => fact.text),
    ].join('\n');
    if (introducesLinksOrMarkup(written, source)) return null;
    return {
      title,
      content: {
        topic,
        context,
        explanation: explanation.slice(0, CONTEXT_MAX_TERMS),
        facts: citedFacts(facts, sourceCount).slice(0, CONTEXT_MAX_FACTS),
      },
    };
  }

  /** One analysis call through the panel, with its cost recorded. */
  private async ask<T extends object>(
    context: WorkerContext,
    chains: LiveCouncilChains,
    request: { system: string; source: string; maxTokens: number },
    parse: (content: string) => T | null,
  ): Promise<T | null> {
    const reply = await this.council.draftThenMerge(
      context,
      chains,
      {
        system: request.system,
        user: streamDataBlock(request.source),
        maxTokens: request.maxTokens,
      },
      parse,
    );
    if (!reply) return null;
    const parsed = parse(reply.content);
    await this.writer.commit(context.lease, (tx) =>
      this.council.recordCost(tx, context, reply, parsed !== null),
    );
    return parsed;
  }

  private async publish(
    context: WorkerContext,
    brief: { title: string; content: ContextBriefContent },
    input: ContextWriteInput,
    span: { startAt: number; endAt: number },
  ): Promise<void> {
    const runId = context.lease.runId;
    const body = renderContextBody(brief.content, input.keywords, input.sources, input.language);
    const key = { runId, eventKey: CONTEXT_EVENT_KEY };
    const earlier = await this.prisma.orm.public.LiveFeedEvent.where(key).select('id').first();
    const row = await this.writer.commit(context.lease, async (tx) => {
      const [created] = await tx.orm.public.LiveFeedEvent.createAll(
        [
          {
            ...key,
            kind: LiveFeedEventKind.CONTEXT,
            startAt: BigInt(span.startAt),
            endAt: BigInt(span.endAt),
            importance: 3,
            title: brief.title,
            body,
            isOpen: false,
          },
        ],
        { onConflict: 'skip' },
      );
      if (created) return created;
      // A new version, so translations of the older text are never shown for this one.
      return requireRow(
        await tx.orm.public.LiveFeedEvent.where(key).updateFirst((event, { fns }) => ({
          title: brief.title,
          body,
          endAt: BigInt(span.endAt),
          version: fns.add(event.version, 1),
        })),
        'LiveFeedEvent',
      );
    });
    const type = earlier ? LiveStreamEventType.CARD_VERSION : LiveStreamEventType.CARD;
    try {
      await this.translations.translateCard(
        context,
        {
          id: row.id,
          title: row.title,
          body: row.body,
          version: row.version,
          startAt: Number(row.startAt),
          language: cardLanguage(row.title, row.body, input.language),
        },
        type,
      );
    } catch (error: unknown) {
      if (error instanceof LeaseLostError) throw error;
      this.logger.warn(`run ${runId}: context translation failed`);
    }
    await this.events.emit([feedEventMessage(type, row)]);
  }

  private sourceBlock(sources: readonly ContextSource[]): string {
    return sources.length === 0
      ? '(none)'
      : sources
          .map(
            (source, index) =>
              `[${String(index + 1)}] ${sanitizeStreamText(source.title)} (${source.host})\n${sanitizeStreamText(source.excerpt)}`,
          )
          .join('\n');
  }

  private researchLanguages(spoken: string | null, viewer: string): string[] {
    const codes = [spoken, viewer, 'en'].flatMap((value) => {
      const code = baseLanguage(value);
      return code === null ? [] : [code];
    });
    return [...new Set(codes)];
  }

  private async transcript(
    runId: string,
  ): Promise<{ text: string; startAt: number; endAt: number }[]> {
    const rows = await this.prisma.orm.public.LiveTranscriptSegment.where({ runId })
      .select('text', 'startAt', 'endAt')
      .orderBy((segment) => segment.startAt.asc())
      .limit(CONTEXT_MAX_SEGMENTS)
      .all();
    return rows.map((row) => ({
      text: row.text,
      startAt: Number(row.startAt),
      endAt: Number(row.endAt),
    }));
  }

  /** What happened, from the summary and highlight cards, newest kept when too long. */
  private async cardDigest(runId: string): Promise<string> {
    const cards = await this.prisma.orm.public.LiveFeedEvent.where({ runId })
      .where((event) => event.kind.in([LiveFeedEventKind.SUMMARY, LiveFeedEventKind.HIGHLIGHT]))
      .select('title', 'body')
      .orderBy((event) => event.startAt.asc())
      .all();
    const digest = cards
      .map((card) => `- ${sanitizeStreamText(card.title)}: ${sanitizeStreamText(card.body)}`)
      .join('\n');
    return digest.slice(-CONTEXT_MAX_CARD_CHARS) || '(none)';
  }

  private async streamTitle(runId: string): Promise<string | null> {
    const run = await this.prisma.orm.public.LiveProcessingRun.where({ id: runId })
      .include('stream', (stream) => stream.select('title'))
      .first();
    return run?.stream?.title ?? null;
  }

  private async isSummaryRun(runId: string): Promise<boolean> {
    const run = await this.prisma.orm.public.LiveProcessingRun.where({ id: runId })
      .include('stream', (stream) => stream.select('accessScope'))
      .first();
    return run?.stream?.accessScope.startsWith(SUMMARY_ACCESS_SCOPE_PREFIX) ?? false;
  }

  /** Written in the newest viewer's language, so that viewer reads it without translation lag. */
  private async viewerLanguage(runId: string, spoken: string | null): Promise<string> {
    const session = await this.prisma.orm.public.LiveViewerSession.where({ runId })
      .select('language')
      .orderBy((viewer) => viewer.createdAt.desc())
      .first();
    return baseLanguage(session?.language) ?? baseLanguage(spoken) ?? 'en';
  }
}
