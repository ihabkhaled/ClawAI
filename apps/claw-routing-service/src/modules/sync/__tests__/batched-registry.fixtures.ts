import { type Mock, vi } from 'vitest';

type Keys = ReadonlyArray<{ provider: string; modelKey: string }>;
type Row = { provider: string; modelKey: string; create: unknown; update: unknown };

/** The sync reads and writes in batches; this answers them from the one-row mocks a spec sets up. */
export function withBatchedMocks(repository: object, manager: object): void {
  const repo = repository as { findByProviderAndModelKey: Mock; upsert: Mock };
  const registry = manager as { getProtectedFieldNames: Mock };
  Object.assign(repo, {
    findManyByKeys: vi.fn(async (keys: Keys) => {
      const found = await Promise.all(
        keys.map(async ({ provider, modelKey }) => {
          const row = (await repo.findByProviderAndModelKey(provider, modelKey)) as object | null;
          return row === null ? [] : [{ ...row, provider, modelKey }];
        }),
      );
      return found.flat();
    }),
    upsertMany: vi.fn(async (rows: Row[]) => {
      for (const { provider, modelKey, create, update } of rows) {
        await repo.upsert(provider, modelKey, create, update);
      }
    }),
  });
  Object.assign(registry, {
    getProtectedFieldNamesByProfile: vi.fn(
      async (ids: string[]) =>
        new Map(
          await Promise.all(
            ids.map(async (id) => [id, await registry.getProtectedFieldNames(id)] as const),
          ),
        ),
    ),
  });
}
