import type {
  SeedRow,
  SettingHistoryEntry,
  SettingHistoryWrite,
  SettingsStore,
  SettingsStoreTransaction,
  StoredSettingRow,
} from '@claw/shared-settings';

/**
 * The repository's contract held in memory, with the same compare-and-set semantics as the Prisma one:
 * an insert needs `expectedVersion` 0, an update or delete needs the stored version, and a mismatch answers
 * null or false. A transaction here is the live store (no rollback), which is enough for the single-write
 * flows under test.
 */
export class InMemorySettingsRepository implements SettingsStore {
  readonly rows = new Map<string, StoredSettingRow>();
  readonly written: SettingHistoryWrite[] = [];
  failList = false;

  async list(): Promise<StoredSettingRow[]> {
    if (this.failList) {
      throw new Error('database unavailable');
    }
    return [...this.rows.values()].sort((a, b) => a.key.localeCompare(b.key));
  }

  async find(key: string): Promise<StoredSettingRow | null> {
    return this.rows.get(key) ?? null;
  }

  async history(key: string, limit: number): Promise<SettingHistoryEntry[]> {
    return this.written
      .filter((entry) => entry.key === key)
      .reverse()
      .slice(0, limit)
      .map((entry) => ({ ...entry, createdAt: new Date(0).toISOString() }));
  }

  async insertDefaults(rows: readonly SeedRow[]): Promise<number> {
    let inserted = 0;
    for (const row of rows) {
      if (!this.rows.has(row.key)) {
        this.rows.set(row.key, {
          key: row.key,
          value: row.value,
          version: 1,
          updatedAt: new Date(0),
          updatedBy: null,
          defaultHash: row.defaultHash,
        });
        inserted += 1;
      }
    }
    return inserted;
  }

  async transaction<T>(work: (tx: SettingsStoreTransaction) => Promise<T>): Promise<T> {
    return work({
      find: (key) => this.find(key),
      list: () => this.list(),
      upsertWithVersion: async (input) => {
        const current = this.rows.get(input.key);
        if ((current?.version ?? 0) !== input.expectedVersion) {
          return null;
        }
        const next: StoredSettingRow = {
          key: input.key,
          value: input.value,
          version: input.expectedVersion + 1,
          updatedAt: new Date(0),
          updatedBy: input.actor,
          defaultHash: current?.defaultHash ?? input.defaultHash,
        };
        this.rows.set(input.key, next);
        return next;
      },
      delete: async (key, expectedVersion) => {
        if (this.rows.get(key)?.version !== expectedVersion) {
          return false;
        }
        this.rows.delete(key);
        return true;
      },
      appendHistory: async (entry) => {
        this.written.push(entry);
      },
    });
  }
}
