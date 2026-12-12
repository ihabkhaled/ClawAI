import { Logger } from '@nestjs/common';

import { ACCOUNT_DELETION_MAX_ITERATIONS } from '../../constants/account-deletion.constants';
import { AccountDeletionService } from '../account-deletion.service';

type Store = {
  shares: Array<{ id: string; owner: string; files: string[] }>;
  threads: Array<{ id: string; owner: string }>;
  messages: Array<{ id: string; threadId: string }>;
  receipts: Array<{ id: string; owner: string }>;
  deliveries: Array<{ id: string; owner: string }>;
  templates: Array<{ id: string; owner: string }>;
  usage: Array<{ owner: string }>;
};

/** A small in-memory stand-in for the repository: it removes rows for real, so reruns can be checked. */
function buildFakes(store: Store) {
  const repository = {
    findShareBatch: vi.fn(async (userId: string, limit: number) => {
      const own = store.shares.filter((share) => share.owner === userId).slice(0, limit);
      return { shareIds: own.map((s) => s.id), storedFileIds: own.flatMap((s) => s.files) };
    }),
    deleteShares: vi.fn(async (userId: string, ids: string[]) => {
      const before = store.shares.length;
      store.shares = store.shares.filter((s) => !(s.owner === userId && ids.includes(s.id)));
      return { shares: before - store.shares.length, messages: 0, assets: 0 };
    }),
    findThreadIds: vi.fn(async (userId: string, limit: number) =>
      store.threads
        .filter((t) => t.owner === userId)
        .slice(0, limit)
        .map((t) => t.id),
    ),
    deleteMessageBatch: vi.fn(async (_userId: string, threadIds: string[], limit: number) => {
      const page = store.messages.filter((m) => threadIds.includes(m.threadId)).slice(0, limit);
      store.messages = store.messages.filter((m) => !page.includes(m));
      return {
        messages: page.length,
        attachments: 0,
        deliveryRecords: 0,
        receipts: 0,
        turnCharges: 0,
      };
    }),
    deleteThreads: vi.fn(async (userId: string, ids: string[]) => {
      const before = store.threads.length;
      store.threads = store.threads.filter((t) => !(t.owner === userId && ids.includes(t.id)));
      return before - store.threads.length;
    }),
    deleteReceiptBatch: vi.fn(async (userId: string, limit: number) => {
      const page = store.receipts.filter((r) => r.owner === userId).slice(0, limit);
      store.receipts = store.receipts.filter((r) => !page.includes(r));
      return page.length;
    }),
    deleteDeliveryRecordBatch: vi.fn(async (userId: string, limit: number) => {
      const page = store.deliveries.filter((r) => r.owner === userId).slice(0, limit);
      store.deliveries = store.deliveries.filter((r) => !page.includes(r));
      return page.length;
    }),
    deletePromptTemplateBatch: vi.fn(async (userId: string, limit: number) => {
      const page = store.templates.filter((r) => r.owner === userId).slice(0, limit);
      store.templates = store.templates.filter((r) => !page.includes(r));
      return page.length;
    }),
    forgetSettingsActor: vi.fn(async (_userId: string) => 0),
    deleteDailyUsage: vi.fn(async (userId: string) => {
      const before = store.usage.length;
      store.usage = store.usage.filter((u) => u.owner !== userId);
      return before - store.usage.length;
    }),
  };
  const cache = {
    deleteThreadKeys: vi.fn(async (ids: string[]) => ids.length * 5),
    deleteUserKeys: vi.fn(async () => 1),
  };
  const shareAssets = { deleteCopy: vi.fn().mockResolvedValue(true) };
  const service = new AccountDeletionService(
    repository as never,
    cache as never,
    shareAssets as never,
  );
  return { repository, cache, shareAssets, service };
}

function seed(): Store {
  return {
    shares: [
      { id: 's1', owner: 'user-1', files: ['f1', 'f2'] },
      { id: 's2', owner: 'user-2', files: ['f9'] },
    ],
    threads: [
      { id: 't1', owner: 'user-1' },
      { id: 't2', owner: 'user-1' },
      { id: 't3', owner: 'user-2' },
    ],
    messages: [
      { id: 'm1', threadId: 't1' },
      { id: 'm2', threadId: 't1' },
      { id: 'm3', threadId: 't2' },
      { id: 'm4', threadId: 't3' },
    ],
    receipts: [
      { id: 'r1', owner: 'user-1' },
      { id: 'r2', owner: 'user-2' },
    ],
    deliveries: [
      { id: 'd1', owner: 'user-1' },
      { id: 'd2', owner: 'user-2' },
    ],
    templates: [
      { id: 'p1', owner: 'user-1' },
      { id: 'p2', owner: 'user-2' },
    ],
    usage: [{ owner: 'user-1' }, { owner: 'user-2' }],
  };
}

const event = { eventId: 'event-1', userId: 'user-1', deletedAt: '2026-12-12T10:00:00.000Z' };

describe('Chat AccountDeletionService', () => {
  it('purges only the event user: every call carries that id, the other user keeps everything', async () => {
    const store = seed();
    const { service, repository, cache, shareAssets } = buildFakes(store);

    await service.handle(event);

    for (const method of Object.values(repository)) {
      for (const call of method.mock.calls) expect(call[0]).toBe('user-1');
    }
    expect(cache.deleteUserKeys).toHaveBeenCalledWith('user-1');
    expect(cache.deleteThreadKeys).toHaveBeenCalledWith(['t1', 't2']);
    expect(shareAssets.deleteCopy).toHaveBeenCalledTimes(2);
    expect(shareAssets.deleteCopy).toHaveBeenCalledWith('f1');
    expect(shareAssets.deleteCopy).toHaveBeenCalledWith('f2');
    expect(store).toEqual({
      shares: [{ id: 's2', owner: 'user-2', files: ['f9'] }],
      threads: [{ id: 't3', owner: 'user-2' }],
      messages: [{ id: 'm4', threadId: 't3' }],
      receipts: [{ id: 'r2', owner: 'user-2' }],
      deliveries: [{ id: 'd2', owner: 'user-2' }],
      templates: [{ id: 'p2', owner: 'user-2' }],
      usage: [{ owner: 'user-2' }],
    });
  });

  it('forgets the deleted account in the settings registry for that user only', async () => {
    const { service, repository } = buildFakes(seed());

    await service.handle(event);

    expect(repository.forgetSettingsActor).toHaveBeenCalledTimes(1);
    expect(repository.forgetSettingsActor).toHaveBeenCalledWith('user-1');
  });

  it('removes messages before their threads and the public share before the threads', async () => {
    const { service, repository } = buildFakes(seed());

    await service.handle(event);

    const order = (mock: { mock: { invocationCallOrder: number[] } }): number =>
      mock.mock.invocationCallOrder[0] ?? 0;
    expect(order(repository.deleteShares)).toBeLessThan(order(repository.findThreadIds));
    expect(order(repository.deleteMessageBatch)).toBeLessThan(order(repository.deleteThreads));
  });

  it('releases the share copies before the share rows, never blocking on a refused copy', async () => {
    const store = seed();
    const { service, repository, shareAssets } = buildFakes(store);

    await service.handle(event);

    expect(shareAssets.deleteCopy.mock.invocationCallOrder[0]).toBeLessThan(
      repository.deleteShares.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('accepts a later round of the same event', async () => {
    const { service } = buildFakes(seed());
    await expect(service.handle({ ...event, round: 2 })).resolves.toBeUndefined();
  });

  it.each([
    ['not an object', 'nope'],
    ['no user id', { eventId: 'e', deletedAt: '2026-12-12T10:00:00.000Z' }],
    ['empty user id', { ...event, userId: '' }],
    ['bad date', { ...event, deletedAt: 'yesterday' }],
    ['bad round', { ...event, round: -1 }],
  ])('rejects an invalid event (%s) before touching anything', async (_name, bad) => {
    const { service, repository, cache } = buildFakes(seed());

    await expect(service.handle(bad)).rejects.toThrow('Invalid user deletion event');

    for (const method of Object.values(repository)) expect(method).not.toHaveBeenCalled();
    expect(cache.deleteUserKeys).not.toHaveBeenCalled();
  });

  it('propagates a repository failure so the broker retries', async () => {
    const { service, repository } = buildFakes(seed());
    repository.deleteThreads.mockRejectedValueOnce(new Error('connection lost'));

    await expect(service.handle(event)).rejects.toThrow('connection lost');
  });

  it('propagates a Redis failure, keeping the threads listed for the retry', async () => {
    const store = seed();
    const { service, cache } = buildFakes(store);
    cache.deleteThreadKeys.mockRejectedValueOnce(new Error('redis down'));

    await expect(service.handle(event)).rejects.toThrow('redis down');
    expect(store.threads.filter((t) => t.owner === 'user-1')).toHaveLength(2);

    await service.handle(event);
    expect(store.threads.filter((t) => t.owner === 'user-1')).toHaveLength(0);
  });

  it('a second run on a wiped account is a no-op and succeeds', async () => {
    const store = seed();
    const { service, repository } = buildFakes(store);
    await service.handle(event);
    repository.deleteShares.mockClear();
    repository.deleteThreads.mockClear();
    repository.deleteMessageBatch.mockClear();
    const snapshot = JSON.parse(JSON.stringify(store)) as Store;

    await expect(service.handle(event)).resolves.toBeUndefined();

    expect(repository.deleteShares).not.toHaveBeenCalled();
    expect(repository.deleteThreads).not.toHaveBeenCalled();
    expect(repository.deleteMessageBatch).not.toHaveBeenCalled();
    expect(store).toEqual(snapshot);
  });

  it('finishes on retry after a partial failure', async () => {
    const store = seed();
    const { service, repository } = buildFakes(store);
    repository.deleteReceiptBatch.mockRejectedValueOnce(new Error('timeout'));

    await expect(service.handle(event)).rejects.toThrow('timeout');
    expect(store.threads.filter((t) => t.owner === 'user-1')).toHaveLength(0);
    expect(store.receipts.filter((r) => r.owner === 'user-1')).toHaveLength(1);

    await service.handle(event);

    expect(store.receipts.filter((r) => r.owner === 'user-1')).toHaveLength(0);
    expect(store.templates.filter((r) => r.owner === 'user-1')).toHaveLength(0);
    expect(store.usage.filter((u) => u.owner === 'user-1')).toHaveLength(0);
    expect(store.threads).toEqual([{ id: 't3', owner: 'user-2' }]);
  });

  it('throws when a loop never drains, instead of running for ever', async () => {
    const { service, repository } = buildFakes(seed());
    repository.findThreadIds.mockResolvedValue(['t1']);
    repository.deleteThreads.mockResolvedValue(0);

    await expect(service.handle(event)).rejects.toThrow('Account deletion batch cap reached');
    expect(repository.findThreadIds).toHaveBeenCalledTimes(ACCOUNT_DELETION_MAX_ITERATIONS);
  });

  it('keeps the account id out of the log', async () => {
    const { service } = buildFakes(seed());
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockReturnValue();

    await service.handle(event);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const line = String(logSpy.mock.calls[0]?.[0]);
    expect(line).toContain('event=event-1');
    expect(line).not.toContain('user-1');
    logSpy.mockRestore();
  });
});
