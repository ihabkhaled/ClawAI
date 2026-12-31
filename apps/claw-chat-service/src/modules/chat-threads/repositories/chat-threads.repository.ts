import { Injectable } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ChatDailyUsageKind, type ChatThread, Prisma } from '../../../generated/prisma';
import { threadOriginCondition } from '../utilities/thread-origin.utility';
import { type SortOrder } from '../../../common/enums';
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
import { withoutUnusedReplies } from '../../chat-messages/utilities/reply-choice.utility';

@Injectable()
export class ChatThreadsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings?: CachedSettingsReader,
  ) {}

  /** A thread no limit check precedes (labs, seeded threads). It still counts toward the day. */
  async create(data: CreateThreadData): Promise<ChatThread> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`chat:${data.userId}`}, 0))`;
      await takeDailyUsage(transaction, {
        userId: data.userId,
        kind: ChatDailyUsageKind.CHAT,
        limit: null,
      });
      return transaction.chatThread.create({ data });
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
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`chat:${data.userId}`}, 0))`;
      const counted = await takeDailyUsage(transaction, {
        userId: data.userId,
        kind: ChatDailyUsageKind.CHAT,
        limit,
      });
      return counted ? transaction.chatThread.create({ data }) : null;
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
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`chat:${data.userId}`}, 0))`;
      const counted = await takeDailyUsage(transaction, {
        userId: data.userId,
        kind: ChatDailyUsageKind.CHAT,
        limit,
      });
      if (!counted) return null;

      const branch = await transaction.chatThread.create({ data });
      const source = await transaction.chatMessage.findMany({
        where: {
          threadId: sourceThreadId,
          createdAt: includePivot ? { lte: upToCreatedAt } : { lt: upToCreatedAt },
        },
        orderBy: { createdAt: 'asc' },
      });
      await transaction.chatMessage.createMany({
        data: source.map((message) => ({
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
          metadata: message.metadata ?? Prisma.JsonNull,
          createdAt: message.createdAt,
          originalContent: message.originalContent,
          editedAt: message.editedAt,
        })),
      });
      return branch;
    });
  }

  /** A stored pick of a retired model reads as its successor. */
  async findById(id: string): Promise<ChatThread | null> {
    const thread = await this.prisma.chatThread.findUnique({ where: { id } });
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
      metadata: Prisma.JsonValue | null;
    }>;
  } | null> {
    return this.prisma.$transaction(
      async (transaction) => {
        const thread = await transaction.chatThread.findFirst({
          where: { id: threadId, userId },
          select: { id: true, title: true, createdAt: true },
        });
        if (!thread) return null;
        const used = await withoutUnusedReplies(transaction, this.settings, { threadId });
        const messages = await transaction.chatMessage.findMany({
          where: { threadId, ...used },
          select: { id: true, role: true, content: true, createdAt: true, metadata: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take,
        });
        return { thread, messages };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /** One lineage entry, owner-scoped. Null when absent or someone else's. */
  async findLineageEntry(userId: string, threadId: string): Promise<ThreadLineageEntry | null> {
    return this.prisma.chatThread.findFirst({
      where: { id: threadId, userId },
      select: THREAD_LINEAGE_SELECT,
    });
  }

  /** Direct branches of one thread, oldest first, owner-scoped. */
  async findDirectBranches(userId: string, threadId: string): Promise<ThreadLineageEntry[]> {
    return this.prisma.chatThread.findMany({
      where: { userId, branchedFromThreadId: threadId },
      orderBy: { createdAt: 'asc' },
      take: THREAD_LINEAGE_BRANCH_LIMIT,
      select: THREAD_LINEAGE_SELECT,
    });
  }

  async findAll(
    filters: ThreadFilters,
    page: number,
    limit: number,
    sortBy: string,
    sortOrder: SortOrder,
  ): Promise<ThreadWithMessageCount[]> {
    const where = this.buildWhereClause(filters);
    const skip = (page - 1) * limit;

    const threads = (await this.prisma.chatThread.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      include: { _count: { select: { messages: true } } },
    })) as ThreadWithMessageCount[];
    return threads.map((thread) => withCurrentThreadModels(thread));
  }

  async update(id: string, data: UpdateThreadData): Promise<ChatThread> {
    return this.prisma.chatThread.update({ where: { id }, data });
  }

  async delete(id: string): Promise<ChatThread> {
    return this.prisma.chatThread.delete({ where: { id } });
  }

  async countAll(filters: ThreadFilters): Promise<number> {
    const where = this.buildWhereClause(filters);
    return this.prisma.chatThread.count({ where });
  }

  private buildWhereClause(filters: ThreadFilters): Prisma.ChatThreadWhereInput {
    const where: Prisma.ChatThreadWhereInput = {
      userId: filters.userId,
      // Always narrowed to one origin. Leaving it off would list every
      // conversation the user has, which is how the coding agent's runs ended
      // up in the web chat list in the first place.
      // CODING_AGENT admits the CLI's threads too (F094): one shared history.
      origin: threadOriginCondition(filters.origin),
    };

    if (filters.isPinned !== undefined) {
      where.isPinned = filters.isPinned;
    }

    if (filters.isArchived !== undefined) {
      where.isArchived = filters.isArchived;
    }

    if (filters.search) {
      const search = escapeLikePattern(filters.search);
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { messages: { some: { content: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    return where;
  }
}
