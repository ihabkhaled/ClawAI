import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { LiveStreamEventType } from '../../../common/enums/live-stream-event-type.enum';
import { sha256Hex } from '../../../common/utilities/hash.utility';
import { cardLanguage } from '../../../common/utilities/language.utility';
import { introducesLinksOrMarkup } from '../../../common/utilities/plain-text.utility';
import { wordTokens } from '../../../common/utilities/text-similarity.utility';
import { type LiveFeedEvent, LiveFeedEventKind } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LivePolicyService } from '../../policy/services/live-policy.service';
import type { LiveStreamEvent } from '../../realtime/types/live-stream-event.types';
import { LiveResearchClient } from '../adapters/research.adapter';
import {
  FINAL_EVENT_KEY,
  FINAL_MAX_CARDS,
  HIGHLIGHT_MEMORY_LIMIT,
  LYRIC_RESEARCH_MAX_PER_RUN,
  RESEARCH_MAX_PER_RUN,
  RESEARCH_MIN_INTERVAL_MS,
  RESEARCH_QUERY_MAX_CHARS,
  SNAPSHOT_INTERVAL_MS,
  SUMMARY_MIN_NEW_TRANSCRIPT_MS,
  SUMMARY_PAUSE_TRIGGER_MS,
  WEB_NOTE_LIMIT,
  WORKING_SUMMARY_MAX_CHARS,
} from '../constants/processing.constants';
import { FINAL_SYSTEM_PROMPT, SUMMARY_SYSTEM_PROMPT } from '../constants/prompts.constants';
import { LeaseLostError } from '../errors/processing.errors';
import { finalReplySchema, summaryReplySchema } from '../schemas/processing.schemas';
import { FencedRunWriter } from '../services/fenced-run-writer.service';
import { LiveCouncilService } from '../services/live-council.service';
import { RunEventEmitter } from '../services/run-event-emitter.service';
import { TranslationManager } from './translation.manager';
import type {
  CardOutcome,
  ChangedCard,
  FencedTx,
  HighlightOutcome,
  ModelReply,
  OpenCard,
  RememberedHighlight,
  RunMemory,
  SummaryReply,
  SummarySpan,
  TranscriptLine,
  WorkerContext,
} from '../types/processing.types';
import { isDuplicateHighlight } from '../utilities/highlight-dedupe.utility';
import { feedEventMessage } from '../utilities/feed-event.utility';
import { extractJsonObject } from '../utilities/json-reply.utility';
import { lyricResearchQuery } from '../utilities/song-lyrics.utility';
import {
  buildSummaryUserMessage,
  formatWebNotes,
  sanitizeStreamText,
  streamDataBlock,
} from '../utilities/stream-prompt.utility';

/**
 * Topic cards, summaries and highlights (section 4). Called on ≥ 30 s of new transcript
 * or a ≥ 8 s pause, never per chunk; input is the working summary, the open card and the
 * last ≤ 90 s. The reply is strict JSON, schema-validated and refused when it adds links
 * or markup. Writes are fenced; events are published after the commit.
 */
@Injectable()
export class SummaryManager {
  private readonly logger = new Logger(SummaryManager.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: FencedRunWriter,
    private readonly council: LiveCouncilService,
    private readonly policy: LivePolicyService,
    private readonly events: RunEventEmitter,
    private readonly research: LiveResearchClient,
    private readonly translations: TranslationManager,
  ) {}

  shouldSummarize(memory: RunMemory): boolean {
    if (memory.pendingTranscriptMs <= 0) return false;
    if (memory.pendingTranscriptMs >= SUMMARY_MIN_NEW_TRANSCRIPT_MS) return true;
    const pause = (memory.lastMediaAt ?? 0) - (memory.lastSpeechEndAt ?? 0);
    return pause >= SUMMARY_PAUSE_TRIGGER_MS;
  }

  async summarize(context: WorkerContext, memory: RunMemory): Promise<ChangedCard[]> {
    const window = [...memory.recent];
    const first = memory.pendingFirst ?? window[0];
    const last = window.at(-1);
    if (!first || !last) return [];
    memory.pendingTranscriptMs = 0;
    memory.pendingFirst = null;
    memory.lastSummaryWallAt = Date.now();
    const { config } = await this.policy.active();
    // The language the model is told to write in; translation skips only viewers of this language.
    const writtenIn = memory.spokenLanguage;
    const userMessage = buildSummaryUserMessage(memory, window);
    const reply = await this.council.draftThenMerge(
      context,
      { main: config.summaryModelChain, council: config.councilModelChain },
      { system: SUMMARY_SYSTEM_PROMPT, user: userMessage },
      (content) => this.validateSummary(content, userMessage),
    );
    if (!reply) return [];
    const parsed = this.validateSummary(reply.content, userMessage);
    if (!parsed) {
      await this.writer.commit(context.lease, (tx) =>
        this.council.recordCost(tx, context, reply, false),
      );
      return [];
    }
    const changed = await this.apply(context, memory, parsed, reply, { first, last }, writtenIn);
    await this.researchAfterSummary(context, memory, parsed.researchQuery, window);
    return changed;
  }

  /**
   * The model's own search first. When it asked for none but lines were sung, the service searches
   * the lyric itself (at most LYRIC_RESEARCH_MAX_PER_RUN times): a song the model did not place is
   * the case it most often gets wrong, reading a lyric as the singer's real state.
   */
  private async researchAfterSummary(
    context: WorkerContext,
    memory: RunMemory,
    modelQuery: string,
    window: readonly TranscriptLine[],
  ): Promise<void> {
    if (modelQuery.trim() !== '') {
      await this.maybeResearch(context, memory, modelQuery);
      return;
    }
    if (memory.research.lyricSearches >= LYRIC_RESEARCH_MAX_PER_RUN) return;
    const lyricQuery = lyricResearchQuery(window, memory.spokenLanguage);
    if (lyricQuery === '') return;
    if (await this.maybeResearch(context, memory, lyricQuery)) memory.research.lyricSearches += 1;
  }

  /**
   * Runs the web search the summarizer asked for, when the run still has budget: one every
   * `RESEARCH_MIN_INTERVAL_MS`, at most `RESEARCH_MAX_PER_RUN`, never the same query twice. The
   * results feed the NEXT summary call (and the final one). A failure only means no context.
   */
  async maybeResearch(
    context: WorkerContext,
    memory: RunMemory,
    rawQuery: string,
    now = Date.now(),
  ): Promise<boolean> {
    const query = rawQuery.trim().slice(0, RESEARCH_QUERY_MAX_CHARS);
    const key = query.toLowerCase();
    const state = memory.research;
    if (query === '' || state.queries.includes(key)) return false;
    if (state.count >= RESEARCH_MAX_PER_RUN || now - state.lastWallAt < RESEARCH_MIN_INTERVAL_MS) {
      return false;
    }
    state.count += 1;
    state.lastWallAt = now;
    state.queries.push(key);
    const notes = await this.research.search(
      query,
      `live-research:${context.lease.runId}:${String(state.count)}`,
    );
    if (notes.length > 0) memory.webNotes = [...memory.webNotes, ...notes].slice(-WEB_NOTE_LIMIT);
    return true;
  }

  /** On ENDED: one FINAL card covering only the analysed cards of the run (plus its web context). */
  async summarizeFinal(context: WorkerContext, memory?: RunMemory): Promise<void> {
    const runId = context.lease.runId;
    const cards = await this.prisma.orm.public.LiveFeedEvent.where({
      runId,
      kind: LiveFeedEventKind.SUMMARY,
    })
      .orderBy((event) => event.startAt.asc())
      .limit(FINAL_MAX_CARDS)
      .all();
    const first = cards[0];
    const last = cards.at(-1);
    if (!first || !last) return;
    const source = [
      `OUTPUT_LANGUAGE: ${memory?.spokenLanguage ?? 'auto'}`,
      'CARDS:',
      ...cards.map(
        (card) => `- ${sanitizeStreamText(card.title)}: ${sanitizeStreamText(card.body)}`,
      ),
      'WEB_CONTEXT:',
      formatWebNotes(memory?.webNotes ?? []),
    ].join('\n');
    const { config } = await this.policy.active();
    const reply = await this.council.draftThenMerge(
      context,
      { main: config.summaryModelChain, council: config.councilModelChain },
      { system: FINAL_SYSTEM_PROMPT, user: streamDataBlock(source) },
      (content) => {
        const draft = finalReplySchema.safeParse(extractJsonObject(content));
        return draft.success ? draft.data : null;
      },
    );
    if (!reply) return;
    const parsed = finalReplySchema.safeParse(extractJsonObject(reply.content));
    const valid =
      parsed.success &&
      !introducesLinksOrMarkup(`${parsed.data.title}\n${parsed.data.summary}`, source);
    const row = await this.writer.commit(context.lease, async (tx) => {
      await this.council.recordCost(tx, context, reply, valid);
      if (!parsed.success || !valid) return null;
      return tx.orm.public.LiveFeedEvent.upsert({
        create: {
          runId,
          eventKey: FINAL_EVENT_KEY,
          kind: LiveFeedEventKind.FINAL,
          startAt: first.startAt,
          endAt: last.endAt ?? last.startAt,
          title: parsed.data.title,
          body: parsed.data.summary,
          isOpen: false,
        },
        update: {},
        conflictOn: ['runId', 'eventKey'],
      });
    });
    if (!row) return;
    const target = {
      id: row.id,
      title: row.title,
      body: row.body,
      version: row.version,
      startAt: Number(row.startAt),
      language: cardLanguage(row.title, row.body, memory?.spokenLanguage ?? null),
    };
    await this.translateBeforePublish(context, [{ type: LiveStreamEventType.CARD, target }]);
    await this.events.emit([feedEventMessage(LiveStreamEventType.CARD, row)]);
  }

  /** Every 10 min: a compacted LiveMemorySnapshot (long-term memory). */
  async maybeSnapshot(context: WorkerContext, memory: RunMemory, now = Date.now()): Promise<void> {
    if (now - memory.lastSnapshotWallAt < SNAPSHOT_INTERVAL_MS || memory.lastMediaAt === null)
      return;
    memory.lastSnapshotWallAt = now;
    const open = memory.openCard ? `\n${memory.openCard.title}: ${memory.openCard.body}` : '';
    const upToAt = memory.lastMediaAt;
    await this.writer.commit(context.lease, async (tx) => {
      await tx.orm.public.LiveMemorySnapshot.create({
        runId: context.lease.runId,
        upToAt: BigInt(upToAt),
        summary: `${memory.workingSummary}${open}`.trim(),
        keyFacts: memory.highlights.slice(-10).map((highlight) => highlight.text),
      });
    });
  }

  private async apply(
    context: WorkerContext,
    memory: RunMemory,
    reply: SummaryReply,
    model: ModelReply,
    span: SummarySpan,
    writtenIn: string | null,
  ): Promise<ChangedCard[]> {
    const outcome = await this.writer.commit(context.lease, async (tx) => {
      await this.council.recordCost(tx, context, model, true);
      const card = await this.applyCard(tx, context.lease.runId, memory.openCard, reply, span);
      const highlights = await this.applyHighlights(
        tx,
        context.lease.runId,
        memory.highlights,
        reply,
        span.last,
      );
      return { card, highlights };
    });
    if (outcome.card.closed) this.appendWorkingSummary(memory, outcome.card.closed);
    memory.openCard = outcome.card.open;
    memory.highlights = [...memory.highlights, ...outcome.highlights.remembered].slice(
      -HIGHLIGHT_MEMORY_LIMIT,
    );
    const { id, title, body, version, startAt } = outcome.card.open;
    const cards = outcome.card.changed.map((type) => ({
      type,
      target: { id, title, body, version, startAt, language: cardLanguage(title, body, writtenIn) },
    }));
    // Highlights are cards too: a viewer of another language must get them translated.
    const highlights = outcome.highlights.targets.map((target) => ({
      type: LiveStreamEventType.HIGHLIGHT,
      target: { ...target, language: cardLanguage(target.title, target.body, writtenIn) },
    }));
    const changed = [...cards, ...highlights];
    await this.translateBeforePublish(context, changed);
    await this.events.emit([...outcome.card.events, ...outcome.highlights.events]);
    return changed;
  }

  /**
   * Translations go out BEFORE the card itself, so a viewer of another language never sees the
   * original first (owner rule 2026-11-24). A failed translation never holds the card back.
   */
  private async translateBeforePublish(
    context: WorkerContext,
    changed: readonly ChangedCard[],
  ): Promise<void> {
    for (const card of changed) {
      try {
        await this.translations.translateCard(context, card.target, card.type);
      } catch (error: unknown) {
        if (error instanceof LeaseLostError) throw error;
        this.logger.warn(`run ${context.lease.runId}: card ${card.target.id} translation failed`);
      }
    }
  }

  private async applyCard(
    tx: FencedTx,
    runId: string,
    open: OpenCard | null,
    reply: SummaryReply,
    span: SummarySpan,
  ): Promise<CardOutcome> {
    if (open && !reply.topicShift) {
      const row = await this.bumpVersion(tx, open.id, reply.current);
      return {
        open: this.toOpenCard(row),
        closed: null,
        events: [feedEventMessage(LiveStreamEventType.CARD_VERSION, row)],
        changed: [LiveStreamEventType.CARD_VERSION],
      };
    }
    const events: LiveStreamEvent[] = [];
    if (open) {
      const closed = requireRow(
        await tx.orm.public.LiveFeedEvent.where({ id: open.id }).updateFirst({
          isOpen: false,
          endAt: BigInt(span.first.startAt),
        }),
        'LiveFeedEvent',
      );
      events.push(feedEventMessage(LiveStreamEventType.CARD_VERSION, closed));
    }
    const created = await this.createCard(tx, runId, reply.current, span.first);
    events.push(feedEventMessage(LiveStreamEventType.CARD, created));
    return {
      open: this.toOpenCard(created),
      closed: open,
      events,
      changed: [LiveStreamEventType.CARD],
    };
  }

  private async createCard(
    tx: FencedTx,
    runId: string,
    current: SummaryReply['current'],
    first: TranscriptLine,
  ): Promise<LiveFeedEvent> {
    const eventKey = `summary:${String(first.seq)}`;
    const existing = await tx.orm.public.LiveFeedEvent.where({ runId, eventKey }).first();
    if (existing) return this.bumpVersion(tx, existing.id, current);
    const row = await tx.orm.public.LiveFeedEvent.create({
      runId,
      eventKey,
      kind: LiveFeedEventKind.SUMMARY,
      topicKey: eventKey,
      startAt: BigInt(first.startAt),
      importance: current.importance,
      title: current.title,
      body: current.summary,
      evidence: [{ seq: first.seq }],
    });
    await tx.orm.public.LiveFeedEventVersion.create({
      eventId: row.id,
      version: row.version,
      title: row.title,
      body: row.body,
    });
    return row;
  }

  private async bumpVersion(
    tx: FencedTx,
    eventId: string,
    current: SummaryReply['current'],
  ): Promise<LiveFeedEvent> {
    const row = requireRow(
      await tx.orm.public.LiveFeedEvent.where({ id: eventId }).updateFirst((event, { fns }) => ({
        title: current.title,
        body: current.summary,
        importance: current.importance,
        version: fns.add(event.version, 1),
      })),
      'LiveFeedEvent',
    );
    await tx.orm.public.LiveFeedEventVersion.create({
      eventId: row.id,
      version: row.version,
      title: row.title,
      body: row.body,
    });
    return row;
  }

  private async applyHighlights(
    tx: FencedTx,
    runId: string,
    kept: readonly RememberedHighlight[],
    reply: SummaryReply,
    last: TranscriptLine,
  ): Promise<HighlightOutcome> {
    const events: LiveStreamEvent[] = [];
    const remembered: RememberedHighlight[] = [];
    const targets: HighlightOutcome['targets'] = [];
    for (const highlight of reply.highlights) {
      const text = `${highlight.title} ${highlight.summary}`;
      if (isDuplicateHighlight(highlight.type, text, last.startAt, [...kept, ...remembered]))
        continue;
      const tokens = [...wordTokens(highlight.title)].sort().join(' ');
      const eventKey = `hl:${sha256Hex(`${highlight.type}|${tokens}`).slice(0, 24)}`;
      const existing = await tx.orm.public.LiveFeedEvent.where({ runId, eventKey }).first();
      if (existing) continue;
      const row = await tx.orm.public.LiveFeedEvent.create({
        runId,
        eventKey,
        kind: LiveFeedEventKind.HIGHLIGHT,
        highlightType: highlight.type,
        startAt: BigInt(last.startAt),
        endAt: BigInt(last.endAt),
        importance: highlight.importance,
        confidence: highlight.confidence,
        title: highlight.title,
        body: highlight.summary,
        evidence: [{ seq: last.seq, quote: highlight.quote }],
        isOpen: false,
      });
      remembered.push({ type: highlight.type, text, at: last.startAt });
      events.push(feedEventMessage(LiveStreamEventType.HIGHLIGHT, row));
      targets.push({
        id: row.id,
        title: row.title,
        body: row.body,
        version: row.version,
        startAt: Number(row.startAt),
      });
    }
    return { events, remembered, targets };
  }

  private validateSummary(content: string, source: string): SummaryReply | null {
    const parsed = summaryReplySchema.safeParse(extractJsonObject(content));
    if (!parsed.success) return null;
    const strings = [
      parsed.data.current.title,
      parsed.data.current.summary,
      ...parsed.data.highlights.flatMap((h) => [h.title, h.summary, h.quote]),
    ];
    return introducesLinksOrMarkup(strings.join('\n'), source) ? null : parsed.data;
  }

  private appendWorkingSummary(memory: RunMemory, closed: OpenCard): void {
    const next = `${memory.workingSummary}\n${closed.title}: ${closed.body}`.trim();
    memory.workingSummary =
      next.length > WORKING_SUMMARY_MAX_CHARS ? next.slice(-WORKING_SUMMARY_MAX_CHARS) : next;
  }

  private toOpenCard(row: LiveFeedEvent): OpenCard {
    return {
      id: row.id,
      eventKey: row.eventKey,
      title: row.title,
      body: row.body,
      version: row.version,
      startAt: Number(row.startAt),
      importance: row.importance,
    };
  }
}
