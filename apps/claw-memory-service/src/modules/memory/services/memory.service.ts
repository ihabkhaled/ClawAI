import { HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { resolvePlanLimit } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import {
  MemoryAuditAction,
  MemorySensitivity,
  MemorySource,
  type MemorySuggestion,
  MemorySuggestionStatus,
  MemoryTextOrigin,
} from '../../../generated/prisma';
import type { MemoryRecord } from '../../../infrastructure/database/prisma/visible-columns.types';
import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { type PaginatedResult } from '../../../common/types';
import { MemoryAuditService } from '../../memory-audit/services/memory-audit.service';
import { MemoryPreferenceService } from '../../memory-preferences/services/memory-preference.service';
import { MemorySuggestionRepository } from '../../memory-suggestions/repositories/memory-suggestion.repository';
import { MemoryRepository } from '../repositories/memory.repository';
import { MemoryEmbeddingManager } from '../managers/memory-embedding.manager';
import { MemoryExtractionManager } from '../managers/memory-extraction.manager';
import { MemorySensitivityManager } from '../managers/memory-sensitivity.manager';
import { type SensitivityVerdict } from '../types/memory-sensitivity.types';
import { type CreateMemoryDto } from '../dto/create-memory.dto';
import { type UpdateMemoryDto } from '../dto/update-memory.dto';
import { type ListMemoriesQueryDto } from '../dto/list-memories-query.dto';
import { parseOptionalDate } from '../../../common/utilities/date-coerce.utility';
import { ResourceEntitlementService } from '../../../common/services/resource-entitlement.service';
import {
  type CompletedTurn,
  type CreateMemoryBaseData,
  type CreateMemoryData,
  type ExtractedMemory,
  type GuardedMemoryEdit,
  type SaveMemoryFromChatResult,
} from '../types/memory.types';
import { strictestSensitivity } from '../../../common/utilities/strictest-sensitivity.utility';
import { type SaveMemoryFromChatDto } from '../dto/save-memory-from-chat.dto';
import { textOriginOf } from '../utilities/text-origin.utility';

@Injectable()
export class MemoryService implements OnModuleInit {
  private readonly logger = new Logger(MemoryService.name);

  constructor(
    private readonly memoryRepository: MemoryRepository,
    private readonly memoryExtractionManager: MemoryExtractionManager,
    private readonly sensitivityManager: MemorySensitivityManager,
    private readonly embeddingManager: MemoryEmbeddingManager,
    private readonly suggestionRepository: MemorySuggestionRepository,
    private readonly auditService: MemoryAuditService,
    private readonly preferenceService: MemoryPreferenceService,
    private readonly rabbitMQService: RabbitMQService,
    private readonly entitlementService: ResourceEntitlementService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.rabbitMQService.subscribe(EventPattern.MESSAGE_COMPLETED, async (data: unknown) => {
      await this.handleMessageCompleted(data);
    });
  }

  /** A memory the user adds: their own words unless it is tied to a chat or labelled as made elsewhere. */
  async createFromUser(userId: string, dto: CreateMemoryDto): Promise<MemoryRecord> {
    const typed =
      dto.sourceThreadId === undefined &&
      dto.sourceMessageId === undefined &&
      (dto.source ?? MemorySource.USER_MANUAL) === MemorySource.USER_MANUAL;
    return this.createMemory(userId, dto, typed ? MemoryTextOrigin.OWN : null);
  }

  async createMemory(
    userId: string,
    dto: CreateMemoryDto,
    textOrigin: MemoryTextOrigin | null = null,
  ): Promise<MemoryRecord> {
    this.logger.log(`createMemory: type=${dto.type} userId=${userId} scope=${dto.scope ?? 'USER'}`);
    // The server always classifies. The client's value can only raise the label, and no
    // client field (sensitivity or source) switches masking off.
    const verdict = this.sensitivityManager.classify(dto.content);
    const sensitivity = strictestSensitivity(verdict.verdict, dto.sensitivity);
    if (sensitivity === MemorySensitivity.REDACTED) {
      return this.createRedacted(userId, dto, verdict, textOrigin);
    }
    const memory = await this.createWithinLimit(userId, {
      ...this.toCreateData(userId, dto),
      textOrigin,
      content: dto.content,
      sensitivity,
      provenanceJson: dto.provenanceJson,
    });
    await this.recordAudit(userId, memory.id, MemoryAuditAction.CREATED, {
      source: memory.source,
    });
    // Fire-and-forget embedding; failure is logged inside the manager and is
    // non-blocking on the create response.
    void this.embeddingManager.embedOne(memory.id, memory.content);
    void this.rabbitMQService.publish(EventPattern.MEMORY_EXTRACTED, {
      memoryId: memory.id,
      userId,
      type: memory.type,
      timestamp: new Date().toISOString(),
    });
    return memory;
  }

  /** Raw redacted content is never persisted: the masked text is stored instead. */
  private async createRedacted(
    userId: string,
    dto: CreateMemoryDto,
    verdict: SensitivityVerdict,
    textOrigin: MemoryTextOrigin | null,
  ): Promise<MemoryRecord> {
    const memory = await this.createWithinLimit(userId, {
      ...this.toCreateData(userId, dto),
      textOrigin,
      content: verdict.redactedPreview ?? '[REDACTED]',
      sensitivity: MemorySensitivity.REDACTED,
      provenanceJson: {
        ...(dto.provenanceJson ?? {}),
        redactionReason: verdict.reason,
        redactedAt: new Date().toISOString(),
      },
    });
    await this.recordAudit(userId, memory.id, MemoryAuditAction.REDACTED, {
      reason: verdict.reason,
    });
    void this.rabbitMQService.publish(EventPattern.MEMORY_REDACTED, {
      memoryId: memory.id,
      userId,
      reason: verdict.reason ?? 'regex_match',
      timestamp: new Date().toISOString(),
    });
    return memory;
  }

  private toCreateData(userId: string, dto: CreateMemoryDto): CreateMemoryBaseData {
    return {
      userId,
      type: dto.type,
      sourceThreadId: dto.sourceThreadId,
      sourceMessageId: dto.sourceMessageId,
      scope: dto.scope,
      scopeRef: dto.scopeRef,
      tags: dto.tags,
      category: dto.category,
      priority: dto.priority,
      confidence: dto.confidence,
      source: dto.source ?? MemorySource.USER_MANUAL,
      retentionPolicy: dto.retentionPolicy,
      expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : undefined,
      pinned: dto.pinned,
    };
  }

  /**
   * "Save this as memory" said in a chat (owner feature 11). Keyed on the
   * user message: a redelivered or retried turn returns the memory it already
   * made instead of a duplicate. Same masking, plan gate and limit as a
   * manual create — this is a manual create, just typed in a chat.
   */
  async saveFromChat(dto: SaveMemoryFromChatDto): Promise<SaveMemoryFromChatResult> {
    const existing = await this.memoryRepository.findBySourceMessage(
      dto.userId,
      dto.sourceMessageId,
    );
    if (existing) {
      this.logger.log(
        `saveFromChat: message=${dto.sourceMessageId} already saved — ${existing.id}`,
      );
      return { memory: existing, created: false };
    }
    const memory = await this.createMemory(
      dto.userId,
      {
        type: dto.type,
        content: dto.content,
        sourceThreadId: dto.sourceThreadId,
        sourceMessageId: dto.sourceMessageId,
        source: MemorySource.USER_MANUAL,
      },
      textOriginOf(dto.outsideText),
    );
    return { memory, created: true };
  }

  async getMemories(
    userId: string,
    query: ListMemoriesQueryDto,
  ): Promise<PaginatedResult<MemoryRecord>> {
    this.logger.debug(
      `getMemories: userId=${userId} page=${String(query.page)} sort=${query.sort}`,
    );
    const filters = {
      userId,
      type: query.type,
      isEnabled: query.isEnabled,
      search: query.search,
      scope: query.scope,
      scopeRef: query.scopeRef,
      source: query.source,
      sensitivity: query.sensitivity,
      tag: query.tag,
      category: query.category,
      pinnedOnly: query.pinnedOnly,
      sort: query.sort,
    };
    const [memories, total] = await Promise.all([
      this.memoryRepository.findAll(filters, query.page, query.limit),
      this.memoryRepository.countAll(filters),
    ]);
    return {
      data: memories,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getMemory(id: string, userId: string): Promise<MemoryRecord> {
    const memory = await this.memoryRepository.findById(id);
    if (!memory) throw new EntityNotFoundException('MemoryRecord', id);
    this.validateOwnership(memory, userId);
    return memory;
  }

  async updateMemory(id: string, userId: string, dto: UpdateMemoryDto): Promise<MemoryRecord> {
    this.logger.log(`updateMemory: id=${id} userId=${userId}`);
    const memory = await this.memoryRepository.findById(id);
    if (!memory) throw new EntityNotFoundException('MemoryRecord', id);
    this.validateOwnership(memory, userId);
    const guarded = this.guardEdit(memory, dto);
    const updated = await this.memoryRepository.update(id, {
      type: dto.type,
      content: guarded.content,
      isEnabled: dto.isEnabled,
      scope: dto.scope,
      scopeRef: dto.scopeRef,
      tags: dto.tags,
      category: dto.category,
      priority: dto.priority,
      retentionPolicy: dto.retentionPolicy,
      expiresAt: parseOptionalDate(dto.expiresAt),
      sensitivity: guarded.sensitivity,
      pinned: dto.pinned,
      pausedUntil: parseOptionalDate(dto.pausedUntil),
    });
    await this.recordAudit(userId, id, MemoryAuditAction.UPDATED, { fields: Object.keys(dto) });
    if (guarded.content !== undefined && guarded.content !== memory.content) {
      // Content changed → re-embed.
      void this.embeddingManager.embedOne(updated.id, updated.content);
    }
    return updated;
  }

  async deleteMemory(id: string, userId: string, confirmForget: boolean): Promise<MemoryRecord> {
    if (!confirmForget) {
      throw new BusinessException(
        'Forget confirmation required',
        'FORGET_CONFIRMATION_REQUIRED',
        HttpStatus.BAD_REQUEST,
      );
    }
    this.logger.log(`deleteMemory: id=${id} userId=${userId}`);
    const memory = await this.memoryRepository.findById(id);
    if (!memory) throw new EntityNotFoundException('MemoryRecord', id);
    this.validateOwnership(memory, userId);
    const deleted = await this.memoryRepository.delete(id);
    await this.recordAudit(userId, id, MemoryAuditAction.DELETED, { type: deleted.type });
    void this.rabbitMQService.publish(EventPattern.MEMORY_FORGOTTEN, {
      memoryId: id,
      userId,
      reason: 'user_forget',
      timestamp: new Date().toISOString(),
    });
    return deleted;
  }

  async toggleMemory(id: string, userId: string): Promise<MemoryRecord> {
    const memory = await this.memoryRepository.findById(id);
    if (!memory) throw new EntityNotFoundException('MemoryRecord', id);
    this.validateOwnership(memory, userId);
    const toggled = await this.memoryRepository.update(id, { isEnabled: !memory.isEnabled });
    await this.recordAudit(userId, id, MemoryAuditAction.TOGGLED, { isEnabled: toggled.isEnabled });
    return toggled;
  }

  async getMemoriesForContext(userId: string, limit: number): Promise<MemoryRecord[]> {
    const preference = await this.preferenceService.get(userId);
    if (preference.pausedAll) {
      this.logger.debug(`getMemoriesForContext: userId=${userId} paused — returning []`);
      return [];
    }
    return this.memoryRepository.findEnabledByUserId(userId, limit);
  }

  /**
   * The text and label an edit stores. An edit is a write like any other: a secret is
   * masked as on create, also one an older row still holds in the clear. The label never
   * goes down. An edit that sends neither content nor sensitivity changes neither.
   */
  private guardEdit(memory: MemoryRecord, dto: UpdateMemoryDto): GuardedMemoryEdit {
    if (dto.content === undefined && dto.sensitivity === undefined) {
      return {};
    }
    const verdict = this.sensitivityManager.classify(dto.content ?? memory.content);
    return {
      content: verdict.redactedPreview ?? dto.content,
      sensitivity: strictestSensitivity(memory.sensitivity, verdict.verdict, dto.sensitivity),
    };
  }

  private validateOwnership(memory: MemoryRecord, userId: string): void {
    if (memory.userId !== userId) {
      throw new BusinessException(
        'You do not have access to this memory',
        'FORBIDDEN_MEMORY_ACCESS',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private async recordAudit(
    userId: string,
    memoryId: string | null,
    action: MemoryAuditAction,
    details: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.auditService.record({
        userId,
        memoryId: memoryId ?? null,
        action,
        actor: userId,
        details,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'unknown';
      this.logger.warn(`recordAudit: failed — ${msg}`);
    }
  }

  private async handleMessageCompleted(data: unknown): Promise<void> {
    const turn = this.readCompletedTurn(data);
    if (!turn) return;
    const preference = await this.preferenceService.get(turn.userId);
    if (preference.pausedAll) {
      this.logger.debug(
        `handleMessageCompleted: extraction skipped — userId=${turn.userId} paused`,
      );
      return;
    }
    // Extraction runs on the platform's model and takes no credit hold.
    if (await this.entitlementService.isTrialOver(turn.userId)) {
      return;
    }
    const extracted = await this.memoryExtractionManager.extract(
      turn.userContent,
      turn.assistantContent,
    );
    for (const memory of extracted) {
      await this.suggestExtracted(memory, turn, preference.autoApproveThreshold);
    }
  }

  /** The turn to learn from, or null when this event is not a memory source. */
  private readCompletedTurn(data: unknown): CompletedTurn | null {
    const payload = data as Record<string, unknown>;
    const messageId = payload['messageId'] as string | undefined;
    const threadId = payload['threadId'] as string | undefined;
    if (!messageId || !threadId) {
      this.logger.warn('handleMessageCompleted: missing messageId or threadId');
      return null;
    }
    const assistantContent = payload['content'] as string | undefined;
    if (!assistantContent) {
      return null;
    }
    // SEC-006: turning memory off in a chat used to stop memories being
    // injected into it while still extracting new ones FROM it. Absent means
    // an older publisher, which predates the switch travelling — treated as on.
    if (payload['useMemory'] === false) {
      this.logger.debug(
        `handleMessageCompleted: extraction skipped — thread=${threadId} has memory off`,
      );
      return null;
    }
    return {
      userId: (payload['userId'] as string) ?? 'system',
      threadId,
      messageId,
      userContent: (payload['userContent'] as string | undefined) ?? '',
      assistantContent,
      textOrigin: textOriginOf(payload['outsideText']),
    };
  }

  private async suggestExtracted(
    memory: ExtractedMemory,
    turn: CompletedTurn,
    autoApproveThreshold: number,
  ): Promise<void> {
    const { userId, threadId, messageId } = turn;
    // Use the Ollama-backed classifier here — extraction runs offline and
    // can afford the extra latency for the ambiguous-case verdict.
    const sensitivity = await this.sensitivityManager.classifyWithOllama(memory.content);
    const isDuplicate = await this.memoryRepository.existsSimilar(
      userId,
      memory.type,
      memory.content,
    );
    if (isDuplicate) {
      return;
    }
    const suggestion = await this.suggestionRepository.create({
      userId,
      type: memory.type,
      content:
        sensitivity.verdict === MemorySensitivity.REDACTED
          ? (sensitivity.redactedPreview ?? '[REDACTED]')
          : memory.content,
      confidence: memory.confidence ?? 0.7,
      sensitivity: sensitivity.verdict,
      reason: sensitivity.reason ?? memory.reason ?? null,
      sourceThreadId: threadId,
      sourceMessageId: messageId,
      textOrigin: turn.textOrigin,
    });
    void this.rabbitMQService.publish(EventPattern.MEMORY_SUGGESTED, {
      suggestionId: suggestion.id,
      userId,
      type: suggestion.type,
      confidence: suggestion.confidence,
      sensitivity: suggestion.sensitivity,
      sourceThreadId: threadId,
      sourceMessageId: messageId,
      timestamp: new Date().toISOString(),
    });
    if (
      suggestion.sensitivity === MemorySensitivity.NORMAL &&
      suggestion.confidence >= autoApproveThreshold
    ) {
      await this.autoApproveSuggestion(suggestion, userId);
    }
  }

  private async createWithinLimit(userId: string, data: CreateMemoryData): Promise<MemoryRecord> {
    const entitlements = await this.entitlementService.resolve(userId);
    if (!entitlements.isAdmin && entitlements.plan?.featureGates.allowMemory !== true) {
      throw new BusinessException(
        'Memory is unavailable on this plan',
        'PLAN_FEATURE_DISABLED',
        HttpStatus.FORBIDDEN,
      );
    }
    const memory = await this.memoryRepository.createWithinLimit(
      data,
      resolvePlanLimit(entitlements, (limits) => limits.memoryItems),
    );
    if (!memory) {
      throw new BusinessException(
        'Memory item limit exceeded',
        'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return memory;
  }

  private async autoApproveSuggestion(suggestion: MemorySuggestion, userId: string): Promise<void> {
    const memory = await this.createWithinLimit(userId, {
      userId,
      type: suggestion.type,
      content: suggestion.content,
      sourceThreadId: suggestion.sourceThreadId ?? undefined,
      sourceMessageId: suggestion.sourceMessageId ?? undefined,
      source: MemorySource.AI_EXTRACTED,
      sensitivity: suggestion.sensitivity,
      textOrigin: suggestion.textOrigin,
      confidence: suggestion.confidence,
      provenanceJson: { suggestionId: suggestion.id, autoApproved: true },
    });
    await this.suggestionRepository.decide(suggestion.id, {
      status: MemorySuggestionStatus.AUTO_APPROVED,
      decidedBy: 'auto',
      resultingMemoryId: memory.id,
    });
    await this.recordAudit(userId, memory.id, MemoryAuditAction.APPROVED, {
      suggestionId: suggestion.id,
      automated: true,
    });
    void this.rabbitMQService.publish(EventPattern.MEMORY_APPROVED, {
      memoryId: memory.id,
      suggestionId: suggestion.id,
      userId,
      automated: true,
      timestamp: new Date().toISOString(),
    });
  }
}
