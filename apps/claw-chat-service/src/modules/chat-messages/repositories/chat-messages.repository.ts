import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { withTurnEffortMetadata } from '../utilities/turn-effort.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ChatDailyUsageKind, type ChatMessage, type MessageRole } from '../../../generated/prisma';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import { takeAdvisoryLock } from '../../../common/utilities/advisory-lock.utility';
import { metadataTextIs } from '../../../common/utilities/json-path-condition.utility';
import { toPostgresSafeJson } from '../../../common/utilities/postgres-safe-text.utility';
import { toPostgresSafeMessage } from '../utilities/postgres-safe-message.utility';
import { type CreateMessageData } from '../types/chat-messages.types';
import type { RuntimeV2ToolRow } from '../types/runtime-v2-outside-rows.types';
import { type QuotableMessage } from '../types/message-quote.types';
import { DEEP_RESEARCH_SURFACE_METADATA_KEY } from '../constants/deep-research-surface.constants';
import type { DeepResearchSurfaceScope } from '../types/deep-research-surface.types';
import { findUnusedReplyIds } from '../utilities/reply-choice.utility';
import { takeUserMessageSlot } from '../utilities/deep-research-surface-scope.utility';
import {
  isUnpublishedRuntimeStart,
  readDailyUsage,
  returnDailyUsage,
  takeDailyUsage,
} from '../utilities/daily-usage.utility';

@Injectable()
export class ChatMessagesRepository {
  /** `settings` is not `@Optional()`: a module that forgets it must fail at boot, not feed unused replies to a model. */
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings?: CachedSettingsReader,
  ) {}

  /**
   * Any message that no limit check precedes (labs, seeded threads, answers).
   * A USER turn is still counted toward the day.
   */
  async create(unsafeData: CreateMessageData): Promise<ChatMessage> {
    const data = toPostgresSafeMessage(withTurnEffortMetadata(unsafeData));
    if (data.role !== 'USER') return this.prisma.orm.public.ChatMessage.create(data);
    // The run of a Deep research job's sources (rule 59): its first user message is the one stored at the send.
    const slot = takeUserMessageSlot();
    if (slot !== undefined) return this.storeInDeepResearchSlot(data, slot);
    return this.prisma.transaction(async (transaction) => {
      const thread = await transaction.orm.public.ChatThread.where({ id: data.threadId })
        .select('userId')
        .first();
      if (thread !== null) {
        await takeAdvisoryLock(transaction, `message:${thread.userId}`);
        await takeDailyUsage(transaction, {
          userId: thread.userId,
          kind: ChatDailyUsageKind.MESSAGE,
          limit: null,
        });
      }
      return transaction.orm.public.ChatMessage.create(data);
    });
  }

  /**
   * The user message of a surface run on a job's sources. At the send it was stored once (and counted once toward the
   * day); the run updates that row in place, so its id, its place in the thread and the answers' group stay. A re-run
   * stores a new turn that is not counted again. Either way the message keeps the marker the run is found by.
   */
  private async storeInDeepResearchSlot(
    data: CreateMessageData,
    slot: DeepResearchSurfaceScope,
  ): Promise<ChatMessage> {
    const base =
      typeof data.metadata === 'object' && data.metadata !== null && !Array.isArray(data.metadata)
        ? data.metadata
        : {};
    const metadata = toPostgresSafeJson({
      ...base,
      [DEEP_RESEARCH_SURFACE_METADATA_KEY]: { ...slot.marker },
    });
    const existing =
      slot.adoptUserMessageId === undefined
        ? null
        : await this.prisma.orm.public.ChatMessage.where({ id: slot.adoptUserMessageId }).first();
    return existing !== null && existing.threadId === data.threadId
      ? this.prisma.orm.public.ChatMessage.where({ id: existing.id })
          .updateFirst({ content: data.content, metadata })
          .then((row) => requireRow(row, 'ChatMessage'))
      : this.prisma.orm.public.ChatMessage.create({ ...data, metadata });
  }

  async createUserMessageWithinDailyLimit(
    userId: string,
    unsafeData: CreateMessageData,
    limit: number | null,
  ): Promise<ChatMessage | null> {
    const data = toPostgresSafeMessage(withTurnEffortMetadata(unsafeData));
    return this.prisma.transaction(async (transaction) => {
      await takeAdvisoryLock(transaction, `message:${userId}`);
      const counted = await takeDailyUsage(transaction, {
        userId,
        kind: ChatDailyUsageKind.MESSAGE,
        limit,
      });
      return counted ? transaction.orm.public.ChatMessage.create(data) : null;
    });
  }

  /** What the daily message limit counts: messages sent since UTC midnight, deleted ones included. */
  async countUserMessagesToday(userId: string): Promise<number> {
    return readDailyUsage(this.prisma, { userId, kind: ChatDailyUsageKind.MESSAGE });
  }

  async findById(id: string): Promise<ChatMessage | null> {
    return this.prisma.orm.public.ChatMessage.where({ id }).first();
  }

  /** The message of this thread that carries a Deep research job, if there is one. */
  async findResearchMessage(threadId: string, jobId: string): Promise<ChatMessage | null> {
    return this.prisma.orm.public.ChatMessage.where({ threadId })
      .where(metadataTextIs(['deepResearch', 'jobId'], jobId))
      .first();
  }

  /**
   * The question and the report a chat opened on a finished research job starts with. Nothing is sent to a model, so
   * neither counts toward the daily message limit.
   */
  async createResearchSeed(
    question: CreateMessageData,
    report: CreateMessageData,
    now: Date = new Date(),
  ): Promise<void> {
    await this.prisma.transaction(async (transaction) => {
      await transaction.orm.public.ChatMessage.create({
        ...toPostgresSafeMessage(question),
        createdAt: now,
      });
      await transaction.orm.public.ChatMessage.create({
        ...toPostgresSafeMessage(report),
        createdAt: new Date(now.getTime() + 1),
      });
    });
  }

  /**
   * A page of the thread, newest first. `before` is the id of a message already seen: the page holds what comes
   * after it in (createdAt, id) order, so a row inserted ahead of it shifts nothing and messages that share a
   * millisecond are neither skipped nor repeated. An id that no longer exists answers an empty page.
   */
  async findByThreadId(
    threadId: string,
    before: string | undefined,
    limit: number,
  ): Promise<ChatMessage[]> {
    const seen =
      before === undefined
        ? undefined
        : await this.prisma.orm.public.ChatMessage.where({ id: before })
            .select('id', 'createdAt')
            .first();
    return seen === null
      ? []
      : this.prisma.orm.public.ChatMessage.where({ threadId })
          .with(
            (query) =>
              seen !== undefined &&
              query.where((message) =>
                or(
                  message.createdAt.lt(seen.createdAt),
                  and(message.createdAt.eq(seen.createdAt), message.id.lt(seen.id)),
                ),
              ),
          )
          .orderBy([(message) => message.createdAt.desc(), (message) => message.id.desc()])
          .limit(limit)
          .all();
  }

  /**
   * Every message in a thread matching a term, newest first.
   *
   * Returns ids and a snippet rather than whole messages: the caller is
   * building a jump-to list, and shipping the full bodies of a hundred matches
   * to render a dozen one-line previews is wasted on both sides.
   *
   * Case-insensitive `contains`, matching how thread-level search already
   * works. That is a sequential scan over the thread's rows — acceptable
   * because it is scoped to one thread, unlike the cross-thread search, which
   * is the one that will need an index first.
   */
  async searchByThreadId(
    threadId: string,
    term: string,
    take: number,
  ): Promise<Array<{ id: string; role: MessageRole; content: string; createdAt: Date }>> {
    return this.prisma.orm.public.ChatMessage.where({ threadId })
      .where((message) => message.content.ilike(`%${term}%`))
      .select('id', 'role', 'content', 'createdAt')
      .orderBy((message) => message.createdAt.desc())
      .limit(take)
      .all();
  }

  /**
   * The whole thread in conversation order.
   *
   * Ascending, unpaginated, and capped by the caller — a published snapshot has
   * to be the complete transcript in the order it happened, and paging it would
   * risk publishing a conversation with a hole in the middle. The replies the
   * user did not pick in a comparison are left out (ADR-351).
   */
  async findAllByThreadIdAscending(threadId: string, take: number): Promise<ChatMessage[]> {
    const unused = await findUnusedReplyIds(this.prisma, this.settings, { threadIds: [threadId] });
    return this.prisma.orm.public.ChatMessage.where({ threadId })
      .with((query) => unused.length > 0 && query.where((message) => message.id.notIn(unused)))
      .orderBy((message) => message.createdAt.asc())
      .limit(take)
      .all();
  }

  /** Every agent run record of a thread, oldest first: what the outside-text rule reads. */
  async findToolRowsByThreadId(threadId: string): Promise<RuntimeV2ToolRow[]> {
    return this.prisma.orm.public.ChatMessage.where({ threadId, role: 'TOOL' })
      .select('content', 'metadata')
      .orderBy((message) => message.createdAt.asc())
      .all();
  }

  /** `usedOnly` leaves out the replies the user did not pick, as a share does. */
  async countByThreadId(threadId: string, usedOnly = false): Promise<number> {
    const unused = usedOnly
      ? await findUnusedReplyIds(this.prisma, this.settings, { threadIds: [threadId] })
      : [];
    const { total } = await this.prisma.orm.public.ChatMessage.where({ threadId })
      .with((query) => unused.length > 0 && query.where((message) => message.id.notIn(unused)))
      .aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  /** Whether the user message `sourceMessageId` got an answer (or an error row) at or after `since`. */
  async hasAnswerSince(threadId: string, sourceMessageId: string, since: Date): Promise<boolean> {
    const answer = await this.prisma.orm.public.ChatMessage.where({ threadId, role: 'ASSISTANT' })
      .where((message) => message.createdAt.gte(since))
      .where(metadataTextIs(['sourceMessageId'], sourceMessageId))
      .select('id')
      .first();
    return answer !== null;
  }

  /** The history a model and the platform read, newest first, without the replies the user did not pick (ADR-351). */
  async findRecentByThreadId(threadId: string, limit: number): Promise<ChatMessage[]> {
    const unused = await findUnusedReplyIds(this.prisma, this.settings, { threadIds: [threadId] });
    return this.prisma.orm.public.ChatMessage.where({ threadId })
      .with((query) => unused.length > 0 && query.where((message) => message.id.notIn(unused)))
      .orderBy((message) => message.createdAt.desc())
      .limit(limit)
      .all();
  }

  /**
   * Output tokens and wall time of the model's newest long answers, across every chat: the measured streaming speed
   * the Deep research check reads (numbers only, never text). Short answers are left out: they are mostly waiting.
   */
  async recentSpeedSamples(
    provider: string,
    model: string,
    minOutputTokens: number,
    take: number,
  ): Promise<Array<{ outputTokens: number; latencyMs: number }>> {
    const rows = await this.prisma.orm.public.ChatMessage.where({
      role: 'ASSISTANT',
      provider,
      model,
    })
      .where((message) => and(message.outputTokens.gte(minOutputTokens), message.latencyMs.gt(0)))
      .select('outputTokens', 'latencyMs')
      .orderBy((message) => message.createdAt.desc())
      .limit(take)
      .all();
    return rows.flatMap((row) =>
      row.outputTokens === null || row.latencyMs === null
        ? []
        : [{ outputTokens: row.outputTokens, latencyMs: row.latencyMs }],
    );
  }

  /** The newest message of one role on a thread, or null when there is none. */
  async findLatestByThreadIdAndRole(
    threadId: string,
    role: MessageRole,
  ): Promise<ChatMessage | null> {
    return this.prisma.orm.public.ChatMessage.where({ threadId, role })
      .orderBy((message) => message.createdAt.desc())
      .first();
  }

  async updateFeedback(id: string, feedback: string | null): Promise<ChatMessage> {
    return this.prisma.orm.public.ChatMessage.where({ id })
      .updateFirst({ feedback })
      .then((row) => requireRow(row, 'ChatMessage'));
  }

  /**
   * Drops every message in the thread created after the given instant.
   *
   * Used when a prompt is edited and re-run: the answers below it were replies
   * to a question that no longer exists, and leaving them would attach an
   * answer to something nobody asked.
   *
   * Compares on `createdAt` rather than on an ordering column because there is
   * none. A same-millisecond sibling would survive, which in practice cannot
   * happen — an assistant reply is seconds behind the prompt it answers.
   */
  async deleteCreatedAfter(threadId: string, createdAt: Date): Promise<number> {
    const result = await this.prisma.orm.public.ChatMessage.where({ threadId })
      .where((message) => message.createdAt.gt(createdAt))
      .deleteAndCount();
    return result;
  }

  /**
   * Rewinds a thread: drops every message after `messageId`, keeping it.
   *
   * The pivot is re-read inside the transaction and matched on both id and
   * thread, so a message from another conversation cannot be used as the cut
   * point and a concurrent delete cannot leave a half-applied rewind. Returns
   * `null` when the pivot is not in this thread, else how many rows were
   * removed (attachments cascade with their message).
   */
  async deleteAfterMessage(threadId: string, messageId: string): Promise<number | null> {
    return this.prisma.transaction(async (transaction) => {
      const pivot = await transaction.orm.public.ChatMessage.where({ id: messageId, threadId })
        .select('createdAt')
        .first();
      if (!pivot) return null;
      const result = await transaction.orm.public.ChatMessage.where({ threadId })
        .where((message) => message.createdAt.gt(pivot.createdAt))
        .deleteAndCount();
      return result;
    });
  }

  /**
   * Replaces a message's text, keeping the first version.
   *
   * `originalContent` is written only when it is still null, so a second edit
   * does not lose the text as first sent.
   */
  async replaceContent(id: string, content: string, originalContent: string | null): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ChatMessage.where({ id }).updateFirst({
        content,
        editedAt: new Date(),
        ...(originalContent === null ? {} : { originalContent }),
      }),
      'ChatMessage',
    );
  }

  async deleteByThreadId(threadId: string): Promise<number> {
    const result = await this.prisma.orm.public.ChatMessage.where({ threadId }).deleteAndCount();
    return result;
  }

  /**
   * Removes one message. The only caller undoes a runtime start that could not be
   * published: that user turn never reached a model and the failure is ours, so
   * its daily count is given back. Only such a still-`pending` start is given
   * back; deleting any delivered message never lowers the count.
   */
  async deleteById(id: string): Promise<void> {
    await this.prisma.transaction(async (transaction) => {
      const message = await transaction.orm.public.ChatMessage.where({ id })
        .select('role', 'createdAt', 'metadata', 'threadId')
        .first();
      const thread =
        message?.role === 'USER' && isUnpublishedRuntimeStart(message.metadata)
          ? await transaction.orm.public.ChatThread.where({ id: message.threadId })
              .select('userId')
              .first()
          : null;
      if (message !== null && thread !== null) {
        await takeAdvisoryLock(transaction, `message:${thread.userId}`);
        await returnDailyUsage(
          transaction,
          { userId: thread.userId, kind: ChatDailyUsageKind.MESSAGE },
          message.createdAt,
        );
      }
      requireRow(
        await transaction.orm.public.ChatMessage.where({ id }).deleteFirst(),
        'ChatMessage',
      );
    });
  }

  /**
   * The subset of `ids` that are messages of `threadId`, with their roles.
   * Thread-scoped in the WHERE clause: an id from another conversation is
   * simply absent from the result, never read.
   */
  async findQuotableInThread(threadId: string, ids: readonly string[]): Promise<QuotableMessage[]> {
    return this.prisma.orm.public.ChatMessage.where({ threadId })
      .where((message) => and(message.id.in([...ids]), message.role.in(['USER', 'ASSISTANT'])))
      .select('id', 'role')
      .all();
  }

  /**
   * Replaces the metadata only while `metadata.contextSave.status` is still
   * `from` — one statement, so two clicks on the "which pack?" card cannot
   * both claim the save (ADR-134). True when this call won.
   */
  async transitionContextSave(
    id: string,
    from: string,
    metadata: InputJsonValue,
    savingSince?: string,
  ): Promise<boolean> {
    // An abandoned SAVING record is taken over only by the caller that saw THIS
    // claim time, so two tabs recovering it at once cannot both win.
    const claimed = await this.prisma.orm.public.ChatMessage.where({ id })
      .where(metadataTextIs(['contextSave', 'status'], from))
      .with(
        (query) =>
          savingSince !== undefined &&
          query.where(metadataTextIs(['contextSave', 'savingSince'], savingSince)),
      )
      .updateAndCount({ metadata: toPostgresSafeJson(metadata) });
    return claimed === 1;
  }

  async updateMetadata(id: string, metadata: InputJsonValue): Promise<void> {
    requireRow(
      await this.prisma.orm.public.ChatMessage.where({ id }).updateFirst({
        metadata: toPostgresSafeJson(metadata),
      }),
      'ChatMessage',
    );
  }

  /** Writes the end of a delete card only while it still waits, so a late click never hides a result. */
  async closeFileDelete(id: string, metadata: InputJsonValue): Promise<boolean> {
    const count = await this.prisma.orm.public.ChatMessage.where({ id })
      .where(metadataTextIs(['fileDelete', 'status'], 'NEEDS_CONFIRM'))
      .updateAndCount({ metadata: toPostgresSafeJson(metadata) });
    return count > 0;
  }

  /** One more run of this user turn: `metadata.fileRunCounter`, in one statement so none is lost. */
  async countFileRerun(id: string): Promise<void> {
    await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE "chat_messages"
      SET "metadata" = jsonb_set(
        CASE WHEN jsonb_typeof("metadata") = 'object' THEN "metadata" ELSE '{}'::jsonb END,
        '{fileRunCounter}',
        to_jsonb(CASE WHEN jsonb_typeof("metadata" -> 'fileRunCounter') = 'number'
          THEN ("metadata" ->> 'fileRunCounter')::numeric + 1 ELSE 1 END)
      )
      WHERE "id" = ${id}`
        .affectedCount()
        .build(),
    );
  }

  /**
   * Rewrites an assistant message in place (the Deep research report, a section at a time). Returns false when the
   * message is gone, which is how the writer learns the chat or the account was deleted and stops spending tokens.
   */
  async updateAssistantContent(
    id: string,
    patch: { content: string; metadata: InputJsonValue; provider?: string; model?: string },
  ): Promise<boolean> {
    const safe = toPostgresSafeMessage({
      threadId: '',
      role: 'ASSISTANT',
      content: patch.content,
    });
    const result = await this.prisma.orm.public.ChatMessage.where({
      id,
      role: 'ASSISTANT',
    }).updateAndCount({
      content: safe.content,
      metadata: toPostgresSafeJson(patch.metadata),
      ...(patch.provider === undefined ? {} : { provider: patch.provider }),
      ...(patch.model === undefined ? {} : { model: patch.model }),
    });
    return result === 1;
  }
}
