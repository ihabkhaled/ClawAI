import { type Mock, vi } from 'vitest';
import {
  MemoryAuditAction,
  MemoryRetention,
  MemoryScope,
  MemorySensitivity,
  MemorySource,
  MemoryType,
} from '../../../generated/prisma';
import type { MemoryRecord } from '../../../infrastructure/database/prisma/visible-columns.types';
import { MemoryService } from '../services/memory.service';
import { type MemoryRepository } from '../repositories/memory.repository';
import { type MemoryEmbeddingManager } from '../managers/memory-embedding.manager';
import { type MemoryExtractionManager } from '../managers/memory-extraction.manager';
import { MemorySensitivityManager } from '../managers/memory-sensitivity.manager';
import { type MemorySuggestionRepository } from '../../memory-suggestions/repositories/memory-suggestion.repository';
import { type MemoryAuditService } from '../../memory-audit/services/memory-audit.service';
import { type MemoryPreferenceService } from '../../memory-preferences/services/memory-preference.service';
import type { CreateMemoryDto } from '../dto/create-memory.dto';

function makeStub<T extends object>(): T {
  const cache: Record<string | symbol, Mock> = {};
  return new Proxy({} as T, {
    get: (_target, prop) => {
      cache[prop] ??= vi.fn();
      return cache[prop];
    },
  });
}

function buildMemoryRecord(overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id: 'mem-1',
    userId: 'user-1',
    type: MemoryType.FACT,
    content: 'Pretend memory content',
    sourceThreadId: null,
    sourceMessageId: null,
    textOrigin: null,
    isEnabled: true,
    scope: MemoryScope.USER,
    scopeRef: null,
    tags: [],
    category: null,
    priority: 50,
    confidence: 1,
    source: MemorySource.USER_MANUAL,
    sensitivity: MemorySensitivity.NORMAL,
    retentionPolicy: MemoryRetention.PERMANENT,
    expiresAt: null,
    pinned: false,
    pausedUntil: null,
    qualityScore: 0.5,
    useCount: 0,
    lastUsedAt: null,
    provenanceJson: null,
    embeddedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('MemoryService (V2)', () => {
  let memoryRepo: MemoryRepository;
  let extraction: MemoryExtractionManager;
  let sensitivity: MemorySensitivityManager;
  let embeddingManager: MemoryEmbeddingManager;
  let suggestionRepo: MemorySuggestionRepository;
  let auditService: MemoryAuditService;
  let preferenceService: MemoryPreferenceService;
  let rabbit: { publish: ReturnType<typeof vi.fn>; subscribe: ReturnType<typeof vi.fn> };
  let service: MemoryService;
  let entitlementStub: { resolve: Mock; isTrialOver: Mock };

  beforeEach(() => {
    memoryRepo = makeStub<MemoryRepository>();
    extraction = makeStub<MemoryExtractionManager>();
    sensitivity = new MemorySensitivityManager();
    embeddingManager = makeStub<MemoryEmbeddingManager>();
    suggestionRepo = makeStub<MemorySuggestionRepository>();
    auditService = makeStub<MemoryAuditService>();
    preferenceService = makeStub<MemoryPreferenceService>();
    rabbit = { publish: vi.fn(), subscribe: vi.fn() };
    entitlementStub = {
      resolve: vi.fn().mockResolvedValue({ isAdmin: true }),
      isTrialOver: vi.fn().mockResolvedValue(false),
    };
    service = new MemoryService(
      memoryRepo,
      extraction,
      sensitivity,
      embeddingManager,
      suggestionRepo,
      auditService,
      preferenceService,
      rabbit as unknown as ConstructorParameters<typeof MemoryService>[7],
      entitlementStub as never,
    );
  });

  it('creates a normal memory and records audit', async () => {
    const created = buildMemoryRecord();
    (memoryRepo.createWithinLimit as unknown as Mock).mockResolvedValue(created);

    const dto: CreateMemoryDto = {
      type: MemoryType.FACT,
      content: 'My favourite colour is blue.',
    };

    const result = await service.createMemory('user-1', dto);

    expect(result).toEqual(created);
    expect(memoryRepo.createWithinLimit).toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        action: MemoryAuditAction.CREATED,
      }),
    );
  });

  it('rejects creation when the atomic memory-item limit is exhausted', async () => {
    (memoryRepo.createWithinLimit as unknown as Mock).mockResolvedValue(null);
    service = new MemoryService(
      memoryRepo,
      extraction,
      sensitivity,
      embeddingManager,
      suggestionRepo,
      auditService,
      preferenceService,
      rabbit as never,
      {
        resolve: vi.fn().mockResolvedValue({
          isAdmin: false,
          plan: { featureGates: { allowMemory: true }, limits: { memoryItems: 10 } },
        }),
      } as never,
    );

    await expect(
      service.createMemory('user-1', { type: MemoryType.FACT, content: 'Blocked' }),
    ).rejects.toMatchObject({ code: 'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED', status: 429 });
  });

  it('redacts content when sensitivity classifier finds an AWS key', async () => {
    const created = buildMemoryRecord({
      content: 'AK********0000',
      sensitivity: MemorySensitivity.REDACTED,
    });
    (memoryRepo.createWithinLimit as unknown as Mock).mockResolvedValue(created);

    const dto: CreateMemoryDto = {
      type: MemoryType.FACT,
      content: 'My AWS key is AKIA1234567890ABCDEF',
    };

    const result = await service.createMemory('user-1', dto);

    expect(result.sensitivity).toBe(MemorySensitivity.REDACTED);
    expect(auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: MemoryAuditAction.REDACTED }),
    );
  });

  it('blocks forget without confirmation', async () => {
    await expect(service.deleteMemory('mem-1', 'user-1', false)).rejects.toMatchObject({
      code: 'FORGET_CONFIRMATION_REQUIRED',
    });
  });

  describe('IDOR — cross-user access is rejected', () => {
    beforeEach(() => {
      // The memory belongs to user-1; every call below comes from "attacker".
      (memoryRepo.findById as unknown as Mock).mockResolvedValue(
        buildMemoryRecord({ userId: 'user-1' }),
      );
    });

    it('getMemory rejects a non-owner with FORBIDDEN_MEMORY_ACCESS', async () => {
      await expect(service.getMemory('mem-1', 'attacker')).rejects.toMatchObject({
        code: 'FORBIDDEN_MEMORY_ACCESS',
      });
    });

    it('updateMemory rejects a non-owner and never calls repository.update', async () => {
      await expect(
        service.updateMemory('mem-1', 'attacker', { content: 'hijacked' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN_MEMORY_ACCESS' });
      expect(memoryRepo.update as unknown as Mock).not.toHaveBeenCalled();
    });

    it('deleteMemory rejects a non-owner even with confirmForget and never deletes', async () => {
      await expect(service.deleteMemory('mem-1', 'attacker', true)).rejects.toMatchObject({
        code: 'FORBIDDEN_MEMORY_ACCESS',
      });
      expect(memoryRepo.delete as unknown as Mock).not.toHaveBeenCalled();
    });

    it('toggleMemory rejects a non-owner', async () => {
      await expect(service.toggleMemory('mem-1', 'attacker')).rejects.toMatchObject({
        code: 'FORBIDDEN_MEMORY_ACCESS',
      });
    });
  });

  describe('learning from a completed chat turn (SEC-006)', () => {
    const completedHandler = async (): Promise<(data: unknown) => Promise<void>> => {
      await service.onModuleInit();
      const call = rabbit.subscribe.mock.calls[0];
      return call?.[1] as (data: unknown) => Promise<void>;
    };
    const payload = (overrides: Record<string, unknown>): Record<string, unknown> => ({
      messageId: 'm-1',
      threadId: 't-1',
      userId: 'user-1',
      content: 'Sure — your deadline is Friday.',
      userContent: 'Remember my deadline is Friday',
      ...overrides,
    });

    beforeEach(() => {
      (preferenceService.get as unknown as Mock).mockResolvedValue({
        pausedAll: false,
        autoApproveThreshold: 0.85,
      });
      (extraction.extract as unknown as Mock).mockResolvedValue([]);
    });

    it('learns nothing from a chat whose memory switch is off', async () => {
      const handle = await completedHandler();

      await handle(payload({ useMemory: false }));

      expect(extraction.extract).not.toHaveBeenCalled();
    });

    it('learns nothing for an account whose trial is over: extraction runs on our model', async () => {
      const handle = await completedHandler();
      entitlementStub.isTrialOver.mockResolvedValue(true);

      await handle(payload({ useMemory: true }));

      expect(extraction.extract).not.toHaveBeenCalled();
    });

    it('still learns from a chat with memory on', async () => {
      const handle = await completedHandler();

      await handle(payload({ useMemory: true }));

      expect(extraction.extract).toHaveBeenCalledWith(
        'Remember my deadline is Friday',
        'Sure — your deadline is Friday.',
      );
    });

    it('treats an event from an older publisher (no switch) as memory on', async () => {
      const handle = await completedHandler();

      await handle(payload({}));

      expect(extraction.extract).toHaveBeenCalledTimes(1);
    });
  });
});
