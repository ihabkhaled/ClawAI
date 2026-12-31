import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { type Mock, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ResourceEntitlementService } from '../../../common/services/resource-entitlement.service';
import { MemorySensitivity, MemorySuggestionStatus, MemoryType } from '../../../generated/prisma';
import type { MemoryRecord } from '../../../infrastructure/database/prisma/visible-columns.types';
import { MemoryAuditService } from '../../memory-audit/services/memory-audit.service';
import { MemoryPreferenceService } from '../../memory-preferences/services/memory-preference.service';
import { MemorySuggestionsController } from '../../memory-suggestions/controllers/memory-suggestions.controller';
import { MemorySuggestionRepository } from '../../memory-suggestions/repositories/memory-suggestion.repository';
import { MemorySuggestionService } from '../../memory-suggestions/services/memory-suggestion.service';
import { MemoryController } from '../controllers/memory.controller';
import { MemoryEmbeddingManager } from '../managers/memory-embedding.manager';
import { MemoryExtractionManager } from '../managers/memory-extraction.manager';
import { MemorySensitivityManager } from '../managers/memory-sensitivity.manager';
import { MemoryRepository } from '../repositories/memory.repository';
import { MemoryService } from '../services/memory.service';

/**
 * Abuse tests (rule 69): a client may raise a memory's sensitivity, never lower
 * the server's classification and never skip masking. Driven through the real
 * routes, Zod pipes and services; only the database and the broker are fakes.
 */
describe('memory sensitivity is a server floor', () => {
  const userId = 'user-1';
  // Put together at run time: no key-shaped literal in the source.
  const secret = ['AKIA', 'ABCDEFGHIJKLMNOP'].join('');
  const withSecret = `deploy key is ${secret} for staging`;
  const softHint = 'my salary review is in May';

  let app: NestExpressApplication;
  let baseUrl: string;
  let createWithinLimit: Mock;
  let create: Mock;
  let update: Mock;
  let findById: Mock;
  let findSuggestion: Mock;

  const record = (over: Partial<MemoryRecord>): MemoryRecord =>
    ({
      id: 'm1',
      userId,
      type: MemoryType.FACT,
      content: 'plain text',
      sensitivity: MemorySensitivity.NORMAL,
      isEnabled: true,
      ...over,
    }) as MemoryRecord;

  beforeEach(async () => {
    createWithinLimit = vi.fn(async (data: object) => record(data));
    create = vi.fn(async (data: object) => record(data));
    update = vi.fn(async (_id: string, data: object) => record(data));
    findById = vi.fn().mockResolvedValue(record({}));
    findSuggestion = vi.fn();
    const moduleRef = await Test.createTestingModule({
      controllers: [MemoryController, MemorySuggestionsController],
      providers: [
        MemoryService,
        MemorySuggestionService,
        MemorySensitivityManager,
        {
          provide: MemoryRepository,
          useValue: { createWithinLimit, create, update, findById },
        },
        {
          provide: MemorySuggestionRepository,
          useValue: { findById: findSuggestion, decide: vi.fn() },
        },
        { provide: MemoryExtractionManager, useValue: {} },
        { provide: MemoryEmbeddingManager, useValue: { embedOne: vi.fn() } },
        { provide: MemoryAuditService, useValue: { record: vi.fn() } },
        { provide: MemoryPreferenceService, useValue: {} },
        { provide: RabbitMQService, useValue: { publish: vi.fn(), subscribe: vi.fn() } },
        {
          provide: ResourceEntitlementService,
          useValue: { resolve: vi.fn().mockResolvedValue({ isAdmin: true }) },
        },
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = { id: userId, email: 'a@b', role: 'USER' };
      next();
    });
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterEach(async () => {
    await app.close();
  });

  async function send(method: string, path: string, body: unknown): Promise<number> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return response.status;
  }

  const written = (mock: Mock, index = 0): { content?: string; sensitivity?: string } =>
    mock.mock.calls[0]?.[index] as { content?: string; sensitivity?: string };

  it('masks a whole private key block on create, update and approval', async () => {
    // Armor and material put together at run time.
    const dashes = '-'.repeat(5);
    const material = 'Qx7+'.repeat(16);
    const key = [
      `${dashes}BEGIN PRIVATE KEY${dashes}`,
      material,
      `${dashes}END PRIVATE KEY${dashes}`,
    ].join(String.fromCharCode(10));
    findSuggestion.mockResolvedValue({
      id: 's1',
      userId,
      type: MemoryType.FACT,
      content: 'plain text',
      confidence: 0.5,
      sensitivity: MemorySensitivity.NORMAL,
      status: MemorySuggestionStatus.PENDING,
    });
    await send('POST', '/memories', { type: 'FACT', content: key, sensitivity: 'NORMAL' });
    await send('PATCH', '/memories/m1', { content: key });
    await send('POST', '/memory-suggestions/s1/approve', { editedContent: key });
    for (const row of [written(createWithinLimit), written(update, 1), written(create)]) {
      expect(row.content).toHaveLength(key.length);
      expect(row.content).not.toContain(material.slice(0, 16));
      expect(row.sensitivity).toBe(MemorySensitivity.REDACTED);
    }
  });

  describe('POST /memories', () => {
    it.each([
      { sensitivity: 'NORMAL' },
      { sensitivity: 'SENSITIVE' },
      { source: 'IMPORTED' },
      { source: 'IMPORTED', sensitivity: 'NORMAL' },
      { source: 'IMPORTED', sensitivity: 'REDACTED' },
    ])('masks a secret whatever the client sends: %o', async (extra) => {
      const status = await send('POST', '/memories', {
        type: 'FACT',
        content: withSecret,
        ...extra,
      });
      expect(status).toBe(201);
      const row = written(createWithinLimit);
      expect(row.content).not.toContain(secret);
      expect(row.content).toHaveLength(withSecret.length);
      expect(row.sensitivity).toBe(MemorySensitivity.REDACTED);
    });

    it('does not lower a SENSITIVE verdict to NORMAL', async () => {
      await send('POST', '/memories', { type: 'FACT', content: softHint, sensitivity: 'NORMAL' });
      expect(written(createWithinLimit).sensitivity).toBe(MemorySensitivity.SENSITIVE);
    });

    it('lets the client raise a NORMAL memory to SENSITIVE', async () => {
      await send('POST', '/memories', {
        type: 'FACT',
        content: 'likes tea',
        sensitivity: 'SENSITIVE',
      });
      expect(written(createWithinLimit)).toMatchObject({
        content: 'likes tea',
        sensitivity: MemorySensitivity.SENSITIVE,
      });
    });
  });

  describe('PATCH /memories/:id', () => {
    it('masks a secret pasted with a NORMAL claim', async () => {
      await send('PATCH', '/memories/m1', { content: withSecret, sensitivity: 'NORMAL' });
      const row = written(update, 1);
      expect(row.content).not.toContain(secret);
      expect(row.sensitivity).toBe(MemorySensitivity.REDACTED);
    });

    it('applies a SENSITIVE verdict to new content when the client sends none', async () => {
      await send('PATCH', '/memories/m1', { content: softHint });
      expect(written(update, 1).sensitivity).toBe(MemorySensitivity.SENSITIVE);
    });

    it.each([MemorySensitivity.SENSITIVE, MemorySensitivity.REDACTED])(
      'never lowers a stored %s label',
      async (stored) => {
        findById.mockResolvedValue(record({ sensitivity: stored }));
        await send('PATCH', '/memories/m1', { sensitivity: 'NORMAL' });
        expect(written(update, 1).sensitivity).toBe(stored);
      },
    );

    it('masks an old unmasked row when it is saved again', async () => {
      findById.mockResolvedValue(record({ content: withSecret }));
      await send('PATCH', '/memories/m1', { content: withSecret, sensitivity: 'NORMAL' });
      const row = written(update, 1);
      expect(row.content).not.toContain(secret);
      expect(row.sensitivity).toBe(MemorySensitivity.REDACTED);
    });

    it('leaves content and label alone for an edit that touches neither', async () => {
      await send('PATCH', '/memories/m1', { pinned: true });
      expect(written(update, 1).content).toBeUndefined();
      expect(written(update, 1).sensitivity).toBeUndefined();
    });
  });

  describe('POST /memory-suggestions/:id/approve', () => {
    const suggestion = (sensitivity: MemorySensitivity): object => ({
      id: 's1',
      userId,
      type: MemoryType.FACT,
      content: 'plain text',
      confidence: 0.5,
      sensitivity,
      status: MemorySuggestionStatus.PENDING,
    });

    it.each([MemorySensitivity.NORMAL, MemorySensitivity.REDACTED])(
      'masks a secret in the edited text of a %s suggestion',
      async (sensitivity) => {
        findSuggestion.mockResolvedValue(suggestion(sensitivity));
        const status = await send('POST', '/memory-suggestions/s1/approve', {
          editedContent: withSecret,
        });
        expect(status).toBe(201);
        const row = written(create);
        expect(row.content).not.toContain(secret);
        expect(row.sensitivity).toBe(MemorySensitivity.REDACTED);
      },
    );

    it('keeps the suggestion label when the edited text is harmless', async () => {
      findSuggestion.mockResolvedValue(suggestion(MemorySensitivity.SENSITIVE));
      await send('POST', '/memory-suggestions/s1/approve', { editedContent: 'likes tea' });
      expect(written(create)).toMatchObject({
        content: 'likes tea',
        sensitivity: MemorySensitivity.SENSITIVE,
      });
    });
  });
});
