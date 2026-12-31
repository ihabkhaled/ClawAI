import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  hasPermission,
  hasPlanFeature,
  type PlanFeature,
  resolvePlanLimit,
} from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern, Permission } from '@claw/shared-types';
import { ChatThreadsRepository } from '../repositories/chat-threads.repository';
import { ChatMessagesRepository } from '../../chat-messages/repositories/chat-messages.repository';
import { type CreateThreadDto } from '../dto/create-thread.dto';
import { type UpdateThreadDto } from '../dto/update-thread.dto';
import { type ListThreadsQueryDto } from '../dto/list-threads-query.dto';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { BranchCut } from '../../../common/enums';
import { type PaginatedResult } from '../../../common/types';
import {
  type RewindThreadResult,
  type ThreadLineage,
  type ThreadWithMessageCount,
} from '../types/chat-threads.types';
import { type ChatThread } from '../../../generated/prisma';
import { THREAD_CREATED_EVENT } from '../constants/chat-threads.constants';
import { ThreadShareRevocationService } from '../../chat-shares/services/thread-share-revocation.service';
import { DailyLimitService } from '../../chat-messages/services/daily-limit.service';
import { copyThreadSettings } from '../utilities/copy-thread-settings.utility';
import { branchLineageFor, buildThreadLineage } from '../utilities/branch-lineage.utility';

@Injectable()
export class ChatThreadsService {
  private readonly logger = new Logger(ChatThreadsService.name);

  constructor(
    private readonly chatThreadsRepository: ChatThreadsRepository,
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly rabbitMQService: RabbitMQService,
    private readonly dailyLimitService: DailyLimitService,
    private readonly shareRevocation: ThreadShareRevocationService,
  ) {}

  async createThread(userId: string, dto: CreateThreadDto): Promise<ChatThread> {
    this.logger.log(
      `createThread: creating thread for user ${userId} with mode=${dto.routingMode ?? 'default'}`,
    );
    const entitlements = await this.dailyLimitService.resolve(userId);
    const thread = await this.chatThreadsRepository.createWithinDailyLimit(
      {
        userId,
        title: dto.title,
        routingMode: dto.routingMode,
        systemPrompt: dto.systemPrompt,
        temperature: dto.temperature,
        maxTokens: dto.maxTokens,
        preferredProvider: dto.preferredProvider,
        preferredModel: dto.preferredModel,
        contextPackIds: dto.contextPackIds,
        origin: dto.origin,
        useCrossThreadContext: dto.useCrossThreadContext,
        useMemory: dto.useMemory,
        useContext: dto.useContext,
        repositoryRef: dto.repositoryRef,
      },
      resolvePlanLimit(entitlements, (limits) => limits.chatsPerDay),
    );
    if (!thread) {
      throw new BusinessException(
        'Daily chat limit exceeded',
        'PLAN_DAILY_CHAT_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    this.logger.log(`createThread: created thread ${thread.id} for user ${userId}`);
    void this.rabbitMQService.publish(THREAD_CREATED_EVENT, {
      threadId: thread.id,
      userId,
      timestamp: new Date().toISOString(),
    });

    return thread;
  }

  /**
   * Copies a conversation up to one message into a new thread.
   *
   * The point is to try a different direction without losing the one you have.
   * Editing a prompt truncates the thread it belongs to; branching leaves the
   * original untouched and explores beside it.
   *
   * Counted against the daily chat ceiling like any other new thread — a branch
   * is a thread, and exempting it would make branching the way around the
   * limit.
   */
  async branchThread(
    userId: string,
    threadId: string,
    fromMessageId: string,
    cut: BranchCut = BranchCut.INCLUDE,
  ): Promise<ChatThread> {
    const source = await this.chatThreadsRepository.findById(threadId);
    if (!source) {
      throw new EntityNotFoundException('ChatThread', threadId);
    }
    this.validateOwnership(source, userId);

    const pivot = await this.chatMessagesRepository.findById(fromMessageId);
    // One expression covers both "no such message" and "a message from another
    // conversation" — the second is what stops one thread's history being
    // grafted onto another.
    if (pivot?.threadId !== threadId) {
      throw new EntityNotFoundException('ChatMessage', fromMessageId);
    }

    const entitlements = await this.dailyLimitService.resolve(userId);
    const branch = await this.chatThreadsRepository.createBranchWithinDailyLimit(
      // The branch is the same conversation up to this point, so it carries the
      // same name and settings. An untitled source stays untitled and the branch
      // names itself from its own first message, which is that same message.
      { userId, ...copyThreadSettings(source), ...branchLineageFor(source, fromMessageId) },
      resolvePlanLimit(entitlements, (limits) => limits.chatsPerDay),
      threadId,
      pivot.createdAt,
      cut === BranchCut.INCLUDE,
    );
    if (!branch) {
      throw new BusinessException(
        'Daily chat limit exceeded',
        'PLAN_DAILY_CHAT_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    this.logger.log(`branchThread: ${threadId} -> ${branch.id} at message ${fromMessageId}`);
    void this.rabbitMQService.publish(THREAD_CREATED_EVENT, {
      threadId: branch.id,
      userId,
      timestamp: new Date().toISOString(),
    });

    return branch;
  }

  /**
   * Rewinds a conversation in place: every message after `afterMessageId` is
   * deleted and the pivot is kept, so the next turn continues from it.
   *
   * Branching copies and leaves the original; rewinding is the in-place
   * counterpart the coding agent's "Rewind to here" needs. Ownership is checked
   * before anything is touched, and an id from another thread answers 404, the
   * same as an id that does not exist, so a probe learns nothing.
   */
  async rewindThread(
    userId: string,
    threadId: string,
    afterMessageId: string,
  ): Promise<RewindThreadResult> {
    await this.getThread(threadId, userId);
    const removedCount = await this.chatMessagesRepository.deleteAfterMessage(
      threadId,
      afterMessageId,
    );
    if (removedCount === null) {
      throw new EntityNotFoundException('ChatMessage', afterMessageId);
    }
    this.logger.log(
      `rewindThread: thread=${threadId} after=${afterMessageId} removed=${String(removedCount)}`,
    );
    return { threadId, afterMessageId, removedCount };
  }

  async getThreads(
    userId: string,
    query: ListThreadsQueryDto,
  ): Promise<PaginatedResult<ThreadWithMessageCount>> {
    const filters = {
      userId,
      origin: query.origin,
      search: query.search,
      isPinned: query.isPinned,
      isArchived: query.isArchived,
    };

    const [threads, total] = await Promise.all([
      this.chatThreadsRepository.findAll(
        filters,
        query.page,
        query.limit,
        query.sortBy,
        query.sortOrder,
      ),
      this.chatThreadsRepository.countAll(filters),
    ]);

    return {
      data: threads,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getThread(id: string, userId: string): Promise<ChatThread> {
    const thread = await this.chatThreadsRepository.findById(id);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', id);
    }
    this.validateOwnership(thread, userId);
    return thread;
  }

  /**
   * Where a thread sits in its branch family: its source (if any) and its
   * direct branches. Owner-checked first, and every read below is scoped to
   * the same user, so a lineage view can never name someone else's thread —
   * even if a stale id pointed at one.
   */
  async getLineage(id: string, userId: string): Promise<ThreadLineage> {
    const thread = await this.getThread(id, userId);
    const [parent, branches] = await Promise.all([
      thread.branchedFromThreadId === null
        ? Promise.resolve(null)
        : this.chatThreadsRepository.findLineageEntry(userId, thread.branchedFromThreadId),
      this.chatThreadsRepository.findDirectBranches(userId, id),
    ]);
    this.logger.debug(`getLineage: thread=${id} parent=${parent?.id ?? 'none'}`);
    return buildThreadLineage(thread, parent, branches);
  }

  /**
   * Turning Judge or Critic on needs the same plan switch and permission as the send. Saved without them, every later
   * message in the thread is refused. Only a change to on is checked, so other settings of the thread still save.
   */
  private async assertReviewSettings(
    userId: string,
    thread: ChatThread,
    dto: UpdateThreadDto,
  ): Promise<void> {
    const turnedOn: PlanFeature[] = [];
    if (dto.judgeEnabled === true && !thread.judgeEnabled) {
      turnedOn.push('allowJudgeMode');
    }
    if (dto.criticEnabled === true && !thread.criticEnabled && dto.judgeEnabled !== false) {
      turnedOn.push('allowCriticReview');
    }
    if (turnedOn.length === 0) {
      return;
    }
    const entitlements = await this.dailyLimitService.resolve(userId);
    if (turnedOn.some((feature) => !hasPlanFeature(entitlements, feature))) {
      this.logger.warn(`updateThread: review setting not on the plan user=${userId}`);
      throw new BusinessException(
        'Feature not available on your plan',
        'PLAN_FEATURE_DISABLED',
        HttpStatus.FORBIDDEN,
      );
    }
    if (!hasPermission(entitlements, Permission.JUDGE_USE)) {
      throw new BusinessException(
        'You do not have permission to perform this action',
        'INSUFFICIENT_PERMISSIONS',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  async updateThread(id: string, userId: string, dto: UpdateThreadDto): Promise<ChatThread> {
    this.logger.log(`updateThread: updating thread ${id}`);
    const thread = await this.chatThreadsRepository.findById(id);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', id);
    }
    this.validateOwnership(thread, userId);
    await this.assertReviewSettings(userId, thread, dto);

    const updated = await this.chatThreadsRepository.update(id, {
      title: dto.title,
      isPinned: dto.isPinned,
      isArchived: dto.isArchived,
      routingMode: dto.routingMode,
      systemPrompt: dto.systemPrompt,
      temperature: dto.temperature,
      maxTokens: dto.maxTokens,
      preferredProvider: dto.preferredProvider,
      preferredModel: dto.preferredModel,
      contextPackIds: dto.contextPackIds,
      judgeEnabled: dto.judgeEnabled,
      judgeModel: dto.judgeModel,
      criticEnabled:
        (dto.judgeEnabled ?? thread.judgeEnabled) === false ? false : dto.criticEnabled,
      criticModel:
        (dto.judgeEnabled ?? thread.judgeEnabled) === false ||
        (dto.criticEnabled ?? thread.criticEnabled) === false
          ? null
          : dto.criticModel,
      qualityThreshold: dto.qualityThreshold,
      maxReRouteAttempts: dto.maxReRouteAttempts,
      useMemory: dto.useMemory,
      useContext: dto.useContext,
      useCrossThreadContext: dto.useCrossThreadContext,
    });
    this.publishToggleEvents(thread, userId, dto);
    return updated;
  }

  private publishToggleEvents(thread: ChatThread, userId: string, dto: UpdateThreadDto): void {
    if (dto.useMemory !== undefined && dto.useMemory !== thread.useMemory) {
      void this.rabbitMQService.publish(EventPattern.CHAT_THREAD_MEMORY_TOGGLED, {
        threadId: thread.id,
        userId,
        useMemory: dto.useMemory,
        timestamp: new Date().toISOString(),
      });
    }
    if (dto.useContext !== undefined && dto.useContext !== thread.useContext) {
      void this.rabbitMQService.publish(EventPattern.CHAT_THREAD_CONTEXT_TOGGLED, {
        threadId: thread.id,
        userId,
        useContext: dto.useContext,
        timestamp: new Date().toISOString(),
      });
    }
  }

  async deleteThread(id: string, userId: string): Promise<ChatThread> {
    this.logger.log(`deleteThread: deleting thread ${id} for user ${userId}`);
    const thread = await this.chatThreadsRepository.findById(id);
    if (!thread) {
      throw new EntityNotFoundException('ChatThread', id);
    }
    this.validateOwnership(thread, userId);

    await this.shareRevocation.revokeForDeletedThread(id, userId);
    await this.chatMessagesRepository.deleteByThreadId(id);
    const deleted = await this.chatThreadsRepository.delete(id);
    await this.shareRevocation.revokeForDeletedThread(id, userId);
    this.logger.log(`deleteThread: deleted thread ${id} and its messages`);
    return deleted;
  }

  private validateOwnership(thread: ChatThread, userId: string): void {
    if (thread.userId !== userId) {
      throw new BusinessException(
        'You do not have access to this thread',
        'FORBIDDEN_THREAD_ACCESS',
        HttpStatus.FORBIDDEN,
      );
    }
  }
}
