import type {
  TunableSettingCollection,
  TunableSettingHistoryCollection,
  TunableSettingHistoryRecord,
  TunableSettingRecord,
  TunableSettingsPrismaClient,
  TunableSettingsSession,
} from '../types/tunable-settings-prisma.types';

type SettingFilter = { key?: string; version?: number };

/**
 * The two settings tables held in memory with the semantics the repository relies on: an update or delete
 * matches on key AND version, and an insert skips a key that is taken. A service's wiring spec provides it
 * where its `PrismaService` goes and runs the real module, repository and controller with no database.
 */
export class InMemorySettingsDatabase implements TunableSettingsPrismaClient {
  readonly settings = new Map<string, TunableSettingRecord>();
  readonly history: TunableSettingHistoryRecord[] = [];
  private tick = 0;

  readonly orm = {
    public: { TunableSetting: this.settingsWhere({}), TunableSettingHistory: this.historyWhere() },
  };

  async transaction<T>(work: (tx: TunableSettingsSession) => Promise<T>): Promise<T> {
    return work(this);
  }

  private matching(filter: SettingFilter): TunableSettingRecord[] {
    return [...this.settings.values()]
      .filter((row) => filter.key === undefined || row.key === filter.key)
      .filter((row) => filter.version === undefined || row.version === filter.version)
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  private settingsWhere(filter: SettingFilter): TunableSettingCollection {
    const collection: TunableSettingCollection = {
      where: (next) => this.settingsWhere({ ...filter, ...next }),
      orderBy: () => collection,
      all: async () => this.matching(filter),
      first: async () => this.matching(filter)[0] ?? null,
      createAndCount: async (rows) => {
        const fresh = rows.filter((row) => !this.settings.has(row.key));
        for (const row of fresh) this.settings.set(row.key, { ...row, updatedAt: this.now() });
        return fresh.length;
      },
      updateAndCount: async (data) => {
        const rows = this.matching(filter);
        for (const row of rows) {
          this.settings.set(row.key, { ...row, ...data, updatedAt: this.now() });
        }
        return rows.length;
      },
      deleteAndCount: async () => {
        const rows = this.matching(filter);
        for (const row of rows) this.settings.delete(row.key);
        return rows.length;
      },
    };
    return collection;
  }

  private historyWhere(key?: string, limit?: number): TunableSettingHistoryCollection {
    const newestFirst = (): TunableSettingHistoryRecord[] =>
      this.history.filter((entry) => key === undefined || entry.key === key).reverse();
    const collection: TunableSettingHistoryCollection = {
      where: (filter) => this.historyWhere(filter.key, limit),
      orderBy: () => collection,
      limit: (count) => this.historyWhere(key, count),
      all: async () => newestFirst().slice(0, limit),
      create: async (data) => {
        this.history.push({ ...data, createdAt: this.now() });
      },
      aggregate: async () => {
        const versions = newestFirst().map((entry) => entry.version);
        return { latest: versions.length === 0 ? null : Math.max(...versions) };
      },
    };
    return collection;
  }

  private now(): Date {
    this.tick += 1;
    return new Date(Date.UTC(2026, 11, 12, 10, 0, this.tick));
  }
}
