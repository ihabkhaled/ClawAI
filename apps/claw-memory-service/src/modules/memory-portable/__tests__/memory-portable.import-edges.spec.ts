import { HttpStatus } from '@nestjs/common';
import { type Mock, vi } from 'vitest';
import { BusinessException } from '../../../common/errors';
import {
  MEMORY_IMPORT_TIME_BUDGET_MS,
  MemoryImportReason,
} from '../constants/memory-portable.constants';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { MemoryPortableService } from '../services/memory-portable.service';

/**
 * Edge cases of the memory import that the abuse spec does not cover: the export's own
 * redaction marker, a plan stop followed by bad lines, a slow import cut by its time
 * budget, and a retry that must not duplicate. The service is driven directly with an
 * in-memory store standing in for the database (fake timers move only `Date`).
 */
describe('MemoryPortableService.importNdjson (edges)', () => {
  const userId = 'user-1';
  let store: Array<{ userId: string; content: string; sensitivity?: string }>;
  let createMemory: Mock;
  let existsByExactContent: Mock;
  let findMany: Mock;
  let service: MemoryPortableService;

  const row = (content: string): string => JSON.stringify({ type: 'FACT', content });
  const planLimit = (): BusinessException =>
    new BusinessException(
      'Memory item limit exceeded',
      'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
      HttpStatus.TOO_MANY_REQUESTS,
    );

  beforeEach(() => {
    store = [];
    createMemory = vi.fn((user: string, dto: { content: string }) => {
      store.push({ userId: user, content: dto.content });
      return Promise.resolve({ id: `m${String(store.length)}` });
    });
    existsByExactContent = vi.fn((user: string, content: string) =>
      Promise.resolve(store.some((m) => m.userId === user && m.content === content)),
    );
    findMany = vi.fn().mockResolvedValue([]);
    service = new MemoryPortableService(
      prismaDouble({ memoryRecord: { findMany } }),
      { createMemory } as never,
      { existsByExactContent } as never,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('the export marks redacted rows, the import does not store the marker', () => {
    const stored = (over: Record<string, unknown>): Record<string, unknown> => ({
      type: 'FACT',
      content: 'plain',
      scope: 'USER',
      scopeRef: null,
      tags: [],
      category: null,
      priority: 50,
      sensitivity: 'NORMAL',
      pinned: false,
      source: 'USER_MANUAL',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      ...over,
    });

    it('re-importing an export skips the redacted row as "redacted" and imports the rest', async () => {
      findMany.mockResolvedValue([
        stored({ content: 'likes tea' }),
        stored({ content: 'XXXXX-secret-masked', sensitivity: 'REDACTED' }),
        stored({ content: 'works at Acme' }),
      ]);
      const exported = await service.exportNdjson(userId);
      expect(exported).toContain('[REDACTED]');
      const result = await service.importNdjson(userId, exported);
      expect(result).toMatchObject({ inserted: 2, skipped: 1, failed: 0, stoppedReason: null });
      expect(result.errors).toEqual([{ index: 1, reason: MemoryImportReason.REDACTED }]);
      expect(store.map((m) => m.content)).toEqual(['likes tea', 'works at Acme']);
      expect(store.some((m) => m.content.includes('[REDACTED]'))).toBe(false);
    });

    it('skips a row whose content is exactly the marker, padded or not, with no DB call', async () => {
      const result = await service.importNdjson(
        userId,
        [row('[REDACTED]'), row('  [REDACTED]\n'), row('about [REDACTED] things')].join('\n'),
      );
      expect(result).toMatchObject({ inserted: 1, skipped: 2 });
      expect(result.errors.map((e) => e.reason)).toEqual(['redacted', 'redacted']);
      expect(createMemory).toHaveBeenCalledTimes(1);
      expect(existsByExactContent).toHaveBeenCalledTimes(1);
    });
  });

  describe('after a plan stop', () => {
    it('keeps the stopping row its own code and labels every later line not_attempted_plan_limit, malformed or not', async () => {
      createMemory.mockResolvedValueOnce({ id: 'm1' }).mockRejectedValueOnce(planLimit());
      const lines = [row('ok'), row('trigger'), '{not json', row('fine'), '[]', '', row('x')];
      const result = await service.importNdjson(userId, lines.join('\n'));
      expect(result).toMatchObject({
        inserted: 1,
        skipped: 5,
        failed: 0,
        stoppedReason: 'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED',
      });
      expect(result.errors).toEqual([
        { index: 1, reason: 'PLAN_MEMORY_ITEM_LIMIT_EXCEEDED' },
        { index: 2, reason: 'not_attempted_plan_limit' },
        { index: 3, reason: 'not_attempted_plan_limit' },
        { index: 4, reason: 'not_attempted_plan_limit' },
        { index: 5, reason: 'not_attempted_plan_limit' },
      ]);
      expect(createMemory).toHaveBeenCalledTimes(2);
      expect(existsByExactContent).toHaveBeenCalledTimes(2);
    });

    it('does not parse the lines after the stop', async () => {
      createMemory.mockRejectedValueOnce(planLimit());
      const parse = vi.spyOn(JSON, 'parse');
      await service.importNdjson(userId, Array.from({ length: 200 }, () => row('x')).join('\n'));
      expect(parse).toHaveBeenCalledTimes(1);
      parse.mockRestore();
    });
  });

  describe('time budget', () => {
    const slowCreate = (stepMs: number): void => {
      createMemory.mockImplementation((user: string, dto: { content: string }) => {
        vi.setSystemTime(Date.now() + stepMs);
        store.push({ userId: user, content: dto.content });
        return Promise.resolve({ id: `m${String(store.length)}` });
      });
    };

    it('stops when the budget is spent and reports the rest as skipped time_budget', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      slowCreate(MEMORY_IMPORT_TIME_BUDGET_MS / 4);
      const lines = Array.from({ length: 10 }, (_, i) => row(`m${String(i)}`));
      const result = await service.importNdjson(userId, lines.join('\n'));
      expect(result).toMatchObject({
        inserted: 4,
        skipped: 6,
        failed: 0,
        stoppedReason: MemoryImportReason.TIME_BUDGET,
      });
      expect(result.errors).toHaveLength(6);
      expect(result.errors.every((e) => e.reason === 'time_budget')).toBe(true);
      expect(result.errors.map((e) => e.index)).toEqual([4, 5, 6, 7, 8, 9]);
      expect(createMemory).toHaveBeenCalledTimes(4);
    });

    it('a fast import is never cut', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const lines = Array.from({ length: 300 }, (_, i) => row(`m${String(i)}`));
      const result = await service.importNdjson(userId, lines.join('\n'));
      expect(result).toMatchObject({ inserted: 300, skipped: 0, stoppedReason: null });
    });

    it('the budget is well under the proxy 60 s read timeout', () => {
      expect(MEMORY_IMPORT_TIME_BUDGET_MS).toBeLessThanOrEqual(40_000);
      expect(MEMORY_IMPORT_TIME_BUDGET_MS).toBeGreaterThanOrEqual(10_000);
    });

    it('a retry of the same file after a cut creates no duplicate and finishes the rest', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const ndjson = Array.from({ length: 10 }, (_, i) => row(`m${String(i)}`)).join('\n');
      slowCreate(MEMORY_IMPORT_TIME_BUDGET_MS / 4);
      const first = await service.importNdjson(userId, ndjson);
      expect(first.inserted).toBe(4);

      createMemory.mockClear();
      createMemory.mockImplementation((user: string, dto: { content: string }) => {
        store.push({ userId: user, content: dto.content });
        return Promise.resolve({ id: 'x' });
      });
      const second = await service.importNdjson(userId, ndjson);
      expect(second).toMatchObject({ inserted: 6, skipped: 4, stoppedReason: null });
      expect(second.errors.filter((e) => e.reason === 'duplicate')).toHaveLength(4);
      expect(store.map((m) => m.content)).toEqual(
        Array.from({ length: 10 }, (_, i) => `m${String(i)}`),
      );
    });
  });

  describe('duplicates', () => {
    it('skips a row whose (user, content) exists, and a repeat inside the same file', async () => {
      store.push({ userId, content: 'already here' });
      const result = await service.importNdjson(
        userId,
        [row('already here'), row('new one'), row('new one')].join('\n'),
      );
      expect(result).toMatchObject({ inserted: 1, skipped: 2, failed: 0 });
      expect(result.errors).toEqual([
        { index: 0, reason: 'duplicate' },
        { index: 2, reason: 'duplicate' },
      ]);
      expect(createMemory).toHaveBeenCalledTimes(1);
    });

    it("looks content up for the signed-in user only (another user's memory is not a duplicate)", async () => {
      store.push({ userId: 'someone-else', content: 'shared text' });
      const result = await service.importNdjson(userId, row('shared text'));
      expect(result.inserted).toBe(1);
      expect(existsByExactContent).toHaveBeenCalledWith(userId, 'shared text');
    });

    it('a failing lookup is a create_failed row with a fixed reason, and the import goes on', async () => {
      existsByExactContent
        .mockRejectedValueOnce(new Error('connection lost password=hunter2'))
        .mockResolvedValue(false);
      const result = await service.importNdjson(userId, [row('a'), row('b')].join('\n'));
      expect(result).toMatchObject({ inserted: 1, skipped: 1, failed: 1 });
      expect(result.errors).toEqual([{ index: 0, reason: 'create_failed' }]);
      expect(JSON.stringify(result)).not.toContain('hunter2');
    });
  });
});
