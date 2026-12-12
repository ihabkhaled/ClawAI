import {
  type SeedRow,
  SettingChangeAction,
  type SettingHistoryEntry,
  type SettingHistoryWrite,
  type SettingsStore,
  type SettingsStoreTransaction,
  type StoredSettingRow,
} from '@claw/shared-settings';

/**
 * The repository's contract held in memory, with the same compare-and-set semantics as the Prisma one: an
 * insert needs `expectedVersion` 0 and lands above every version the key's history held, an update or delete
 * needs the stored version, and a mismatch answers null or false. `afterCommit` runs right after a change
 * commits, which is where a test lets "another admin" write a later history row.
 */
export class InMemorySettingsRepository implements SettingsStore {
  readonly rows = new Map<string, StoredSettingRow>();
  readonly written: SettingHistoryWrite[] = [];
  failList = false;
  afterCommit: (() => void) | undefined;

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
          version: this.highestVersion(row.key) + 1,
          updatedAt: new Date(0),
          updatedBy: null,
          defaultHash: row.defaultHash,
        });
        inserted += 1;
      }
    }
    return inserted;
  }

  /** What another admin's change leaves behind once ours has committed. */
  appendOtherAdminChange(key: string, reason: string): void {
    this.written.push({
      key,
      action: SettingChangeAction.Update,
      version: this.highestVersion(key) + 1,
      oldValue: '1',
      newValue: '2',
      reason,
      actor: 'other-admin',
    });
  }

  async transaction<T>(work: (tx: SettingsStoreTransaction) => Promise<T>): Promise<T> {
    const result = await work(this.transactionClient());
    this.afterCommit?.();
    return result;
  }

  private highestVersion(key: string): number {
    return Math.max(0, ...this.written.filter((entry) => entry.key === key).map((e) => e.version));
  }

  private transactionClient(): SettingsStoreTransaction {
    return {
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
          version:
            current === undefined ? this.highestVersion(input.key) + 1 : input.expectedVersion + 1,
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
    };
  }
}
