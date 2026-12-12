import type {
  TunableSettingHistoryRecord,
  TunableSettingRecord,
  TunableSettingsDelegates,
  TunableSettingsPrismaClient,
} from '../../types/tunable-settings-prisma.types';

/**
 * A Prisma client held in memory with the semantics the repository relies on: `updateMany` and `deleteMany`
 * match on key AND version, `createMany` with `skipDuplicates` inserts nothing for a taken key, and the raw
 * boot insert is `ON CONFLICT DO NOTHING`. Lets the wiring spec run the real repository, service and
 * controller end to end with no database.
 */
export class InMemoryPrisma implements TunableSettingsPrismaClient {
  readonly settings = new Map<string, TunableSettingRecord>();
  readonly history: TunableSettingHistoryRecord[] = [];
  private tick = 0;

  readonly tunableSetting: TunableSettingsDelegates['tunableSetting'] = {
    findMany: async () => [...this.settings.values()].sort((a, b) => a.key.localeCompare(b.key)),
    findUnique: async ({ where }) => this.settings.get(where.key) ?? null,
    createMany: async ({ data }) => {
      let count = 0;
      for (const item of data) {
        if (!this.settings.has(item.key)) {
          this.settings.set(item.key, { ...item, updatedAt: this.now() });
          count += 1;
        }
      }
      return { count };
    },
    updateMany: async ({ where, data }) => {
      const current = this.settings.get(where.key);
      if (current?.version !== where.version) {
        return { count: 0 };
      }
      this.settings.set(where.key, { ...current, ...data, updatedAt: this.now() });
      return { count: 1 };
    },
    deleteMany: async ({ where }) => {
      const current = this.settings.get(where.key);
      if (current?.version !== where.version) {
        return { count: 0 };
      }
      this.settings.delete(where.key);
      return { count: 1 };
    },
  };

  readonly tunableSettingHistory: TunableSettingsDelegates['tunableSettingHistory'] = {
    findMany: async ({ where, take }) =>
      this.history
        .filter((entry) => entry.key === where.key)
        .reverse()
        .slice(0, take),
    create: async ({ data }) => {
      this.history.push({ ...data, createdAt: this.now() });
    },
    aggregate: async ({ where }) => {
      const versions = this.history.filter((e) => e.key === where.key).map((e) => e.version);
      return { _max: { version: versions.length === 0 ? null : Math.max(...versions) } };
    },
  };

  async $transaction<T>(work: (client: TunableSettingsDelegates) => Promise<T>): Promise<T> {
    return work(this);
  }

  /** The boot insert: values are `[id, key, value, key, defaultHash]`, in the order the SQL binds them. */
  async $executeRaw(_query: TemplateStringsArray, ...values: unknown[]): Promise<number> {
    const [, key, value, , defaultHash] = values as [string, string, string, string, string];
    if (this.settings.has(key)) {
      return 0;
    }
    const past = this.history.filter((entry) => entry.key === key).map((entry) => entry.version);
    this.settings.set(key, {
      key,
      value,
      version: Math.max(0, ...past) + 1,
      updatedAt: this.now(),
      updatedByUserId: null,
      defaultHash,
    });
    return 1;
  }

  private now(): Date {
    this.tick += 1;
    return new Date(Date.UTC(2026, 11, 12, 10, 0, this.tick));
  }
}
