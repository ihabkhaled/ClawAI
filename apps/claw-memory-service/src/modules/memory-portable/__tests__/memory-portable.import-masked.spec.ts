import { vi } from 'vitest';
import { MemorySensitivity } from '../../../generated/prisma';
import { MemorySensitivityManager } from '../../memory/managers/memory-sensitivity.manager';
import { MemoryService } from '../../memory/services/memory.service';
import { MemoryImportReason } from '../constants/memory-portable.constants';
import { MemoryPortableService } from '../services/memory-portable.service';

/**
 * A replayed import must not store a second copy of a row the sensitivity classifier
 * masks. The real `MemoryService.createMemory` and the real classifier run here, over an
 * in-memory store, so the stored form is the one production writes.
 */
describe('MemoryPortableService.importNdjson (rows the classifier masks)', () => {
  const userId = 'user-1';
  // A US social security number shape: the classifier's `ssn_us` pattern masks it.
  const secretText = 'my tax number is 123-45-6789, keep it for the forms';
  const maskedText = 'my tax number is 12*****6789, keep it for the forms';
  let store: Array<{ id: string; userId: string; content: string; sensitivity: string }>;
  let service: MemoryPortableService;

  const row = (content: string): string => JSON.stringify({ type: 'FACT', content });

  beforeEach(() => {
    store = [];
    const repository = {
      createWithinLimit: vi.fn(
        (data: { userId: string; content: string; sensitivity: string; type: string }) => {
          const memory = { ...data, id: `m${String(store.length + 1)}` };
          store.push(memory);
          return Promise.resolve(memory);
        },
      ),
      existsByExactContent: vi.fn((user: string, ...contents: string[]) =>
        Promise.resolve(store.some((m) => m.userId === user && contents.includes(m.content))),
      ),
    };
    const memoryService = new MemoryService(
      repository as never,
      {} as never,
      new MemorySensitivityManager(),
      { embedOne: vi.fn() } as never,
      {} as never,
      { record: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
      { publish: vi.fn() } as never,
      { resolve: vi.fn().mockResolvedValue({ isAdmin: true, plan: null }) } as never,
    );
    service = new MemoryPortableService({} as never, memoryService, repository as never);
  });

  it('stores the masked form once and skips it as a duplicate on re-import', async () => {
    const first = await service.importNdjson(userId, row(secretText));
    expect(first).toMatchObject({ inserted: 1, skipped: 0 });
    expect(store).toEqual([
      expect.objectContaining({ content: maskedText, sensitivity: MemorySensitivity.REDACTED }),
    ]);

    const second = await service.importNdjson(userId, row(secretText));

    expect(second).toMatchObject({ inserted: 0, skipped: 1, failed: 0 });
    expect(second.errors).toEqual([{ index: 0, reason: MemoryImportReason.DUPLICATE }]);
    expect(store).toHaveLength(1);
  });

  it('treats a repeated masked line inside one file as a duplicate', async () => {
    const result = await service.importNdjson(
      userId,
      [row(secretText), row(secretText)].join('\n'),
    );
    expect(result).toMatchObject({ inserted: 1, skipped: 1 });
    expect(store).toHaveLength(1);
  });

  it('still matches a row already stored unmasked (an explicit override or an older row)', async () => {
    store.push({
      id: 'old',
      userId,
      content: secretText,
      sensitivity: MemorySensitivity.NORMAL,
    });
    const result = await service.importNdjson(userId, row(secretText));
    expect(result).toMatchObject({ inserted: 0, skipped: 1 });
    expect(store).toHaveLength(1);
  });

  it('does not match another user’s masked copy', async () => {
    store.push({
      id: 'other',
      userId: 'user-2',
      content: maskedText,
      sensitivity: MemorySensitivity.REDACTED,
    });
    const result = await service.importNdjson(userId, row(secretText));
    expect(result).toMatchObject({ inserted: 1, skipped: 0 });
    expect(store.filter((m) => m.userId === userId)).toHaveLength(1);
  });
});
