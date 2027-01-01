import { optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ChatDailyUsageKind, type ChatThread } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import type { JsonValue } from '../../../common/types/database-json.types';
import { takeAdvisoryLock } from '../../../common/utilities/advisory-lock.utility';
import { threadOriginCondition } from '../utilities/thread-origin.utility';
import { SortOrder } from '../../../common/enums';
import { escapeLikePattern } from '../../../common/utilities/like-pattern.utility';
import { withCurrentThreadModels } from '../../../common/utilities/model-retirement.utility';
import {
  THREAD_LINEAGE_BRANCH_LIMIT,
  THREAD_LINEAGE_SELECT,
} from '../constants/chat-threads.constants';
import {
  type CreateThreadData,
  type ThreadFilters,
  type ThreadLineageEntry,
  type ThreadWithMessageCount,
  type UpdateThreadData,
} from '../types/chat-threads.types';
import { readDailyUsage, takeDailyUsage } from '../../chat-messages/utilities/daily-usage.utility';
import { findUnusedReplyIds } from '../../chat-messages/utilities/reply-choice.utility';

@Injectable()
export class ChatThreadsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings?: CachedSettingsReader,
  ) {}

  /** A thread no limit check precedes (labs, seeded threads). It still counts toward the day. */
  async create(data: CreateThreadData): Promise<ChatThread> {
    return this.prisma.transaction(async (transaction) => {
      await takeAdvisoryLock(transaction, `chat:${data.userId}`);
      await takeDailyUsage(transaction, {
        userId: data.userId,
        kind: ChatDailyUsageKind.CHAT,
        limit: null,
      });
      return transaction.orm.public.ChatThread.create(data);
    });
  }

  /** What the daily chat limit counts: chats created since UTC midnight, deleted ones included. */
  async countCreatedToday(userId: string): Promise<number> {
    return readDailyUsage(this.prisma, { userId, kind: ChatDailyUsageKind.CHAT });
  }

  async createWithinDailyLimit(
    data: CreateThreadData,
    limit: number | null,
  ): Promise<ChatThread | null> {
    return this.prisma.transaction(async (transaction) => {
      await takeAdvisoryLock(transaction, `chat:${data.userId}`);
      const counted = await takeDailyUsage(transaction, {
        userId: data.userId,
        kind: ChatDailyUsageKind.CHAT,
        limit,
      });
      return counted ? transaction.orm.public.ChatThread.create(data) : null;
    });
  }

  /**
   * Creates a thread holding a copy of another thread's opening messages.
   *
   * One transaction, and under the same advisory lock and daily ceiling as an
   * ordinary new thread — otherwise branching would be a way around the chat
   * limit. Returns null when the ceiling is reached, exactly as
   * `createWithinDailyLimit` does, so the caller has one refusal to handle.
   *
   * Each copied message takes a fresh id — two threads claiming one message id
   * would make the receipts hanging off it ambiguous — but keeps everything
   * else that describes it: `metadata` (the attachment `fileIds` a later turn
   * reads back, the reasoning, research and delivery panels), the token, cost
   * and latency figures of the run that produced it, and its original
   * `createdAt`.
   *
   * The timestamp is load-bearing. Messages are ordered by `createdAt` alone,
   * and a bulk insert that let the column default stamps every row with the
   * same transaction time — so a branch used to come back in whatever order
   * Postgres returned it.
   */
  async createBranchWithinDailyLimit(
    data: CreateThreadData,
    limit: number | null,
    sourceThreadId: string,
    upToCreatedAt: Date,
    includePivot = true,
  ): Promise<ChatThread | null> {
    return this.prisma.transaction(async (transaction) => {
      await takeAdvisoryLock(transaction, `chat:${data.userId}`);
      const counted = await takeDailyUsage(transaction, {
        userId: data.userId,
        kind: ChatDailyUsageKind.CHAT,
        limit,
      });
      if (!counted) return null;

      const branch = await transaction.orm.public.ChatThread.create(data);
      const source = await transaction.orm.public.ChatMessage.where({ threadId: sourceThreadId })
        .where((message) =>
          includePivot ? message.createdAt.lte(upToCreatedAt) : message.createdAt.lt(upToCreatedAt),
        )
        .orderBy((message) => message.createdAt.asc())
        .all();
      await transaction.orm.public.ChatMessage.createAndCount(
        source.map((message) => ({
          threadId: branch.id,
          role: message.role,
          content: message.content,
          provider: message.provider,
          model: message.model,
          routingMode: message.routingMode,
          routerModel: message.routerModel,
          usedFallback: message.usedFallback,
          inputTokens: message.inputTokens,
          outputTokens: message.outputTokens,
          estimatedCost: message.estimatedCost,
          latencyMs: message.latencyMs,
          metadata: message.metadata,
          createdAt: message.createdAt,
          originalContent: message.originalContent,
          editedAt: message.editedAt,
        })),
      );
      // A copy of a message without metadata holds a JSON null, not SQL NULL: the ORM writes only the latter.
      await transaction.execute(
        transaction.raw.sql`
          UPDATE "chat_messages" SET "metadata" = 'null'::jsonb
          WHERE "thread_id" = ${branch.id} AND "metadata" IS NULL`
          .affectedCount()
          .build(),
      );
      return branch;
    });
  }

  /** A stored pick of a retired model reads as its successor. */
  async findById(id: string): Promise<ChatThread | null> {
    const thread = await this.prisma.orm.public.ChatThread.where({ id }).first();
    return thread ? withCurrentThreadModels(thread) : thread;
  }

  async findOwnedSnapshotThread(
    userId: string,
    threadId: string,
    take: number,
  ): Promise<{
    thread: { id: string; title: string | null; createdAt: Date };
    messages: Array<{
      id: string;
      role: string;
      content: string;
      createdAt: Date;
      metadata: JsonValue | null;
    }>;
  } | null> {
    return this.prisma.transaction(
      async (transaction) => {
        const thread = await transaction.orm.public.ChatThread.where({ id: threadId, userId })
          .select('id', 'title', 'createdAt')
          .first();
        if (!thread) return null;
        const unused = await findUnusedReplyIds(transaction, this.settings, {
          threadIds: [threadId],
        });
        const messages = await transaction.orm.public.ChatMessage.where({ threadId })
          .with((query) => unused.length > 0 && query.where((message) => message.id.notIn(unused)))
          .select('id', 'role', 'content', 'createdAt', 'metadata')
          .orderBy([(message) => message.createdAt.asc(), (message) => message.id.asc()])
          .limit(take)
          .all();
        return { thread, messages };
      },
      { isolationLevel: 'Serializable' },
    );
  }

  /** One lineage entry, owner-scoped. Null when absent or someone else's. */
  async findLineageEntry(userId: string, threadId: string): Promise<ThreadLineageEntry | null> {
    return this.prisma.orm.public.ChatThread.where({ id: threadId, userId })
      .select(...THREAD_LINEAGE_SELECT)
      .first();
  }

  /** Direct branches of one thread, oldest first, owner-scoped. */
  async findDirectBranches(userId: string, threadId: string): Promise<ThreadLineageEntry[]> {
    return this.prisma.orm.public.ChatThread.where({ userId, branchedFromThreadId: threadId })
      .select(...THREAD_LINEAGE_SELECT)
      .orderBy((thread) => thread.createdAt.asc())
      .limit(THREAD_LINEAGE_BRANCH_LIMIT)
      .all();
  }

  async findAll(
    filters: ThreadFilters,
    page: number,
    limit: number,
    sortBy: string,
    sortOrder: SortOrder,
  ): Promise<ThreadWithMessageCount[]> {
    const column = sortBy === 'createdAt' || sortBy === 'title' ? sortBy : 'updatedAt';
    const threads = await this.filtered(filters)
      .include('messages', (messages) => messages.count())
      .orderBy((thread) => {
        const time = column === 'createdAt' ? thread.createdAt : thread.updatedAt;
        const field = column === 'title' ? thread.title : time;
        return sortOrder === SortOrder.ASC ? field.asc() : field.desc();
      })
      .offset((page - 1) * limit)
      .limit(limit)
      .all();
    return threads.map(({ messages, ...thread }) =>
      withCurrentThreadModels({ ...thread, _count: { messages } }),
    );
  }

  async update(id: string, data: UpdateThreadData): Promise<ChatThread> {
    return this.prisma.orm.public.ChatThread.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'ChatThread'));
  }

  async delete(id: string): Promise<ChatThread> {
    return this.prisma.orm.public.ChatThread.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'ChatThread'));
  }

  async countAll(filters: ThreadFilters): Promise<number> {
    const { total } = await this.filtered(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  private filtered(filters: ThreadFilters): PrismaModels['ChatThread'] {
    // Always narrowed to one origin. Leaving it off would list every
    // conversation the user has, which is how the coding agent's runs ended
    // up in the web chat list in the first place.
    // CODING_AGENT admits the CLI's threads too (F094): one shared history.
    const origin = threadOriginCondition(filters.origin);
    const { isPinned, isArchived } = filters;
    const search = filters.search ? `%${escapeLikePattern(filters.search)}%` : undefined;
    return this.prisma.orm.public.ChatThread.where({ userId: filters.userId })
      .where((thread) =>
        typeof origin === 'string' ? thread.origin.eq(origin) : thread.origin.in(origin.in),
      )
      .with(optionalFilters({ isPinned, isArchived }))
      .with(
        (query) =>
          search !== undefined &&
          query.where((thread) =>
            or(
              thread.title.ilike(search),
              thread.messages.some((message) => message.content.ilike(search)),
            ),
          ),
      );
  }
}
